import "server-only";
import { createHash } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { GUIDES, type GuideId } from "@/lib/nom035/guides";
import { maskConditional, scoreWorker } from "@/lib/nom035/score";
import { evaluateG1 } from "@/lib/nom035/guia1";
import type { NormalizedResponse } from "@/lib/nom035/importer";
import { JORNADA_DIURNA } from "@/lib/nom035/demographics";

/** Calcula y guarda una respuesta (en línea o importada). Los reactivos condicionados se anulan si el filtro es "No". */
export async function saveResponse(
  evaluationId: string, guide: GuideId, r: NormalizedResponse, source: "EN_LINEA" | "IMPORTACION",
) {
  const items = maskConditional(guide, r.items, r.servesClients, r.isBoss) as Record<number, number | null>;
  const sc = scoreWorker(guide, items);
  const ats = evaluateG1(r.g1);
  const [row] = await db.insert(schema.responses).values({
    evaluationId, source,
    submittedAt: r.submittedAt ?? new Date(),
    // Todo el personal trabaja de 8:00 a 15:00
    demographics: { ...r.demographics, jornada: JORNADA_DIURNA }, physical: r.physical, items,
    servesClients: r.servesClients, isBoss: r.isBoss,
    guideI: r.g1.some((x) => x !== null) ? r.g1 : null,
    atsEvent: ats.event, atsRequires: ats.requiresEvaluation,
    finalScore: sc.final, finalLevel: sc.finalLevel, categories: sc.categories, domains: sc.domains,
    comment: r.comment, batch: r.batch ?? null,
  }).returning({ id: schema.responses.id });
  if (r.contactName) await db.insert(schema.confidentialContacts).values({ responseId: row.id, name: r.contactName });
  if (r.identity) await db.insert(schema.respondentIdentities).values({ responseId: row.id, ...r.identity });
  if (ats.requiresEvaluation) await db.insert(schema.atsFollowups).values({ responseId: row.id });
  return row.id;
}

/** No se muestran resultados de grupos con menos de este número de personas (protección de anonimato). */
export const MIN_GROUP = 5;

/* ---------------- Tablero interactivo ---------------- */

export const DIMENSIONS: { key: string; label: string }[] = [
  // Sale de la identificación del trabajador; solo aparece en el tablero cuando hay más de un centro (evaluación general)
  { key: "centro", label: "Centro de trabajo" },
  // Origen (en línea, lote importado) y mes; sale de la respuesta, no de los datos del trabajador
  { key: "aplicacion", label: "Aplicación" },
  { key: "departamento", label: "Área" },
  { key: "puesto", label: "Puesto" },
  { key: "sexo", label: "Sexo" },
  { key: "edad", label: "Edad" },
  { key: "estadoCivil", label: "Estado civil" },
  { key: "estudios", label: "Estudios" },
  { key: "contratacion", label: "Contratación" },
  { key: "jornada", label: "Jornada" },
  { key: "rotacion", label: "Rotación de turnos" },
  { key: "tiempoPuesto", label: "Antigüedad en el puesto" },
  { key: "experiencia", label: "Experiencia laboral" },
];

/**
 * Aplicación a la que pertenece una respuesta: origen (o lote importado) y mes de respuesta en hora de México,
 * p. ej. "En línea · nov 2026", "Lote 2025-00052 (PDF) · dic 2025". Solo el mes, para no identificar a nadie por la fecha.
 */
export function applicationOf(r: { source: "EN_LINEA" | "IMPORTACION"; batch: string | null; submittedAt: Date }) {
  const month = r.submittedAt.toLocaleDateString("es-MX", { month: "short", year: "numeric", timeZone: "America/Mexico_City" }).replace(".", "");
  return `${r.batch || (r.source === "EN_LINEA" ? "En línea" : "Importación")} · ${month}`;
}

/** Aplicaciones de un conjunto de respuestas con su número de respuestas, de la más antigua a la más reciente. */
export function applicationsOf(rows: { source: "EN_LINEA" | "IMPORTACION"; batch: string | null; submittedAt: Date }[]): [string, number][] {
  const m = new Map<string, { n: number; from: number }>();
  for (const r of rows) {
    const k = applicationOf(r), a = m.get(k) ?? { n: 0, from: r.submittedAt.getTime() };
    a.n++; a.from = Math.min(a.from, r.submittedAt.getTime()); m.set(k, a);
  }
  return [...m].sort((a, b) => a[1].from - b[1].from).map(([k, a]) => [k, a.n]);
}

/** Folio anónimo y estable de una respuesta (no reversible). */
export const folioOf = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 6).toUpperCase();

export type DashRecord = {
  f?: string;
  d: Record<string, string>;
  it: (number | null)[];
  p: Record<string, string>;
  g1: 0 | 1 | 2; // 0 sin acontecimiento, 1 acontecimiento sin criterios, 2 requiere valoración
  cli: boolean | null;
  jefe: boolean | null;
};

/** Datos anónimos por trabajador (sin identificadores, nombres, fechas exactas ni comentarios), en orden aleatorio. */
export async function loadDashboard(evaluationId: string, opts: { folio?: boolean } = {}) {
  const ev = await db.query.evaluations.findFirst({
    where: eq(schema.evaluations.id, evaluationId),
    with: { workplace: { with: { company: true, evaluations: true } } },
  });
  if (!ev) return null;
  const g = GUIDES[ev.guide];
  const withCentro = { identity: { columns: { workCenter: true } } } as const;
  const rows = await db.query.responses.findMany({ where: eq(schema.responses.evaluationId, evaluationId), with: withCentro });
  const toRecord = (r: (typeof rows)[number]): DashRecord => ({
    // Folio anónimo y estable (derivado del id, no reversible); solo para administradores y consultores
    ...(opts.folio ? { f: folioOf(r.id) } : {}),
    d: Object.fromEntries(DIMENSIONS.map(({ key }) => [key, (key === "centro" ? r.identity?.workCenter : key === "aplicacion" ? applicationOf(r) : r.demographics[key]) || "Sin dato"])),
    it: Array.from({ length: g.items }, (_, i) => {
      const v = (r.items as Record<string, number | null>)[i + 1];
      return v === undefined ? null : v;
    }),
    p: Object.fromEntries(Object.entries(r.physical).filter(([, v]) => !!v)) as Record<string, string>,
    g1: r.atsRequires ? 2 : r.atsEvent ? 1 : 0,
    cli: r.servesClients, jefe: r.isBoss,
  });
  const records = rows.map(toRecord);
  for (let i = records.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [records[i], records[j]] = [records[j], records[i]];
  }

  // Evaluaciones anteriores del mismo centro y guía (también anónimas), para comparar periodos con los mismos filtros
  const previous = [];
  for (const pe of ev.workplace.evaluations) {
    if (pe.id === ev.id || pe.guide !== ev.guide || pe.createdAt >= ev.createdAt) continue;
    const pr = await db.query.responses.findMany({ where: eq(schema.responses.evaluationId, pe.id), with: withCentro });
    if (pr.length < MIN_GROUP) continue;
    previous.push({ id: pe.id, name: pe.name, createdAt: pe.createdAt.toISOString(), records: pr.map(toRecord) });
  }
  previous.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Registros de intervención del centro de trabajo (solo datos agregables, sin nombres)
  const [complaintRows, trainingRows, actionRows, atsRows] = await Promise.all([
    db.query.complaints.findMany({ where: eq(schema.complaints.workplaceId, ev.workplaceId) }),
    db.query.trainings.findMany({ where: eq(schema.trainings.workplaceId, ev.workplaceId) }),
    db.query.planActions.findMany({ where: inArray(schema.planActions.evaluationId, [ev.id, ...previous.map((p) => p.id)]) }),
    db.select({ status: schema.atsFollowups.status, identifiedAt: schema.atsFollowups.identifiedAt, canalizedAt: schema.atsFollowups.canalizedAt })
      .from(schema.atsFollowups).innerJoin(schema.responses, eq(schema.responses.id, schema.atsFollowups.responseId))
      .where(eq(schema.responses.evaluationId, ev.id)),
  ]);
  const prevId = previous[0]?.id;
  const intervention = {
    complaints: complaintRows.map((c) => ({ receivedAt: c.receivedAt, closedAt: c.closedAt, category: c.category })),
    trainings: trainingRows.map((t) => ({ area: t.area, attendees: t.attendees, preScore: t.preScore, postScore: t.postScore })),
    prevActions: actionRows.filter((a) => a.evaluationId === prevId).map((a) => ({ domain: a.domain, doneAt: a.doneAt })),
    actions: actionRows.filter((a) => a.evaluationId === ev.id).map((a) => ({ dueDate: a.dueDate, doneAt: a.doneAt })),
    ats: atsRows,
  };

  // Plantilla guardada con la evaluación; las evaluaciones anteriores a esta función usan la vigente del centro.
  const areaHeadcount: Record<string, number> = ev.areaHeadcount ?? Object.fromEntries(
    (await db.query.workplaceAreas.findMany({ where: eq(schema.workplaceAreas.workplaceId, ev.workplaceId) })).map((r) => [r.name, r.headcount]));

  // Metas y cumplimiento: marcas manuales, metas fijadas en esta evaluación y las comprometidas en la anterior
  const prevEv = prevId ? ev.workplace.evaluations.find((e) => e.id === prevId) : undefined;
  const report = await db.query.evaluationReports.findFirst({ where: eq(schema.evaluationReports.evaluationId, ev.id) });
  const goals = {
    compliance: ev.compliance ?? {}, targets: ev.kpiTargets ?? {}, prevTargets: prevEv?.kpiTargets ?? {},
    reportSaved: !!report?.reportDate || !!report?.conclusions,
    exams: (await db.select({ n: sql<number>`count(*)::int` }).from(schema.medicalExams).where(eq(schema.medicalExams.workplaceId, ev.workplaceId)))[0]?.n ?? 0,
    dissemination: await (async () => {
      const rows = await db.select({ n: sql<number>`count(${schema.disseminationAcks.id})::int` }).from(schema.disseminations)
        .leftJoin(schema.disseminationAcks, eq(schema.disseminationAcks.disseminationId, schema.disseminations.id))
        .where(eq(schema.disseminations.workplaceId, ev.workplaceId)).groupBy(schema.disseminations.id);
      const hc = ev.headcount ?? ev.workplace.headcount;
      return rows.length && hc ? Math.min(1, Math.max(...rows.map((r) => r.n)) / hc) : null;
    })(),
  };

  return {
    intervention, areaHeadcount, goals,
    evaluation: {
      id: ev.id, name: ev.name, guide: ev.guide, includeGuideI: ev.includeGuideI,
      company: ev.workplace.company.name, workplace: ev.workplace.name, headcount: ev.headcount ?? ev.workplace.headcount,
      companyId: ev.workplace.companyId, workplaceId: ev.workplaceId,
    },
    records,
    previous,
  };
}
