import Link from "next/link";
import { and, desc, eq, notInArray, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { audit, canEdit, isClient, requireUser } from "@/lib/auth";
import { LevelBadge } from "@/components/Level";
import { folioOf } from "@/lib/results";
import type { Level } from "@/lib/nom035/guides";

export const dynamic = "force-dynamic";

const LIMIT = 100;
const STATUS = { BORRADOR: "Borrador", ABIERTA: "Abierta", CERRADA: "Cerrada" } as const;

/** Minúsculas y sin acentos, igual que fold() en SQL, para buscar "Pérez" escribiendo "perez". */
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const fold = (v: SQL) => sql`translate(lower(${v}), 'áéíóúüñàèìòùâêîôû', 'aeiouunaeiouaeiou')`;
/** Cada palabra buscada debe aparecer en alguno de los campos (en cualquier orden). */
function allTerms(terms: string[], ...cols: SQL[]) {
  const hay = fold(sql`concat_ws(' ', ${sql.join(cols, sql`, `)})`);
  return and(...terms.map((t) => sql`${hay} like ${`%${t.replace(/[\\%_]/g, "\\$&")}%`}`));
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const s = await requireUser();
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const terms = norm(q).split(/\s+/).filter(Boolean);
  // Los nombres de los trabajadores son confidenciales: solo administradores y consultores
  const workersAllowed = canEdit(s);

  // Mismas reglas que canSeeCompany: el cliente solo ve su empresa y nadie ve las ocultas por el modo demo
  const scope = (companyId: typeof schema.companies.id) => and(
    s.hiddenCompanies?.length ? notInArray(companyId, s.hiddenCompanies) : undefined,
    isClient(s) ? eq(companyId, s.companyId ?? "") : undefined,
  );

  const empty = { companies: [], workplaces: [], evaluations: [], workers: [] };
  const found = terms.length === 0 ? empty : await (async () => {
    const C = schema.companies, W = schema.workplaces, E = schema.evaluations, R = schema.responses, I = schema.respondentIdentities, K = schema.confidentialContacts;
    const [companies, workplaces, evaluations, identified, contacts] = await Promise.all([
      db.select({ id: C.id, name: C.name, rfc: C.rfc, sector: C.sector }).from(C)
        .where(and(scope(C.id), allTerms(terms, sql`${C.name}`, sql`${C.rfc}`, sql`${C.sector}`, sql`${C.contact}`)))
        .orderBy(C.name).limit(LIMIT),
      db.select({ id: W.id, name: W.name, address: W.address, company: C.name }).from(W).innerJoin(C, eq(C.id, W.companyId))
        .where(and(scope(C.id), allTerms(terms, sql`${W.name}`, sql`${W.address}`, sql`${C.name}`)))
        .orderBy(C.name, W.name).limit(LIMIT),
      db.select({ id: E.id, name: E.name, status: E.status, workplace: W.name, company: C.name, createdAt: E.createdAt }).from(E)
        .innerJoin(W, eq(W.id, E.workplaceId)).innerJoin(C, eq(C.id, W.companyId))
        .where(and(scope(C.id), allTerms(terms, sql`${E.name}`, sql`${W.name}`, sql`${C.name}`)))
        .orderBy(desc(E.createdAt)).limit(LIMIT),
      workersAllowed ? db.select({ rid: R.id, at: R.submittedAt, score: R.finalScore, level: R.finalLevel, atsRequires: R.atsRequires, atsEvent: R.atsEvent,
        name: I.fullName, area: I.area, position: I.position, workCenter: I.workCenter, evalId: E.id, evalName: E.name, company: C.name })
        .from(I).innerJoin(R, eq(R.id, I.responseId)).innerJoin(E, eq(E.id, R.evaluationId))
        .innerJoin(W, eq(W.id, E.workplaceId)).innerJoin(C, eq(C.id, W.companyId))
        .where(and(scope(C.id), allTerms(terms, sql`${I.fullName}`, sql`${I.area}`, sql`${I.position}`, sql`${I.workCenter}`)))
        .orderBy(I.fullName, desc(R.submittedAt)).limit(LIMIT) : [],
      // Quien solo dejó su nombre al pedir atención (sin ficha de identificación)
      workersAllowed ? db.select({ rid: R.id, at: R.submittedAt, score: R.finalScore, level: R.finalLevel, atsRequires: R.atsRequires, atsEvent: R.atsEvent,
        name: K.name, area: sql<string | null>`${R.demographics}->>'departamento'`, position: sql<string | null>`${R.demographics}->>'puesto'`, workCenter: W.name,
        evalId: E.id, evalName: E.name, company: C.name })
        .from(K).innerJoin(R, eq(R.id, K.responseId)).innerJoin(E, eq(E.id, R.evaluationId))
        .innerJoin(W, eq(W.id, E.workplaceId)).innerJoin(C, eq(C.id, W.companyId))
        .where(and(scope(C.id), allTerms(terms, sql`${K.name}`)))
        .orderBy(K.name, desc(R.submittedAt)).limit(LIMIT) : [],
    ]);
    const seen = new Set(identified.map((x) => x.rid));
    const workers = [...identified, ...contacts.filter((x) => !seen.has(x.rid))]
      .sort((a, b) => a.name.localeCompare(b.name, "es") || b.at.getTime() - a.at.getTime()).slice(0, LIMIT);
    return { companies, workplaces, evaluations, workers };
  })();
  if (workersAllowed && terms.length) await audit(s, `search:${found.workers.length}`, "search", q);

  const total = found.companies.length + found.workplaces.length + found.evaluations.length + found.workers.length;
  const fmt = (d: Date) => d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
  const Section = ({ title, count, children }: { title: string; count: number; children: React.ReactNode }) => count === 0 ? null : (
    <section className="card overflow-x-auto">
      <h2 className="px-4 pt-4 font-semibold">{title} <span className="font-normal tabular-nums text-gray-500">{count}{count >= LIMIT ? "+" : ""}</span></h2>
      {children}
    </section>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Buscar</h1>
        <p className="text-sm text-gray-500">
          {workersAllowed ? "Trabajadores (por nombre, área, puesto o centro), empresas, centros de trabajo y evaluaciones." : "Empresas, centros de trabajo y evaluaciones."}
          {" "}No distingue mayúsculas ni acentos.
        </p>
      </div>
      <form action="/admin/buscar" role="search" className="flex gap-2">
        <input type="search" name="q" defaultValue={q} autoFocus placeholder={workersAllowed ? "Ej. Juan Pérez, Contabilidad, Planta Norte…" : "Ej. nombre de la empresa o del centro…"}
          aria-label="Texto a buscar" className="input flex-1" />
        <button className="btn-primary">Buscar</button>
      </form>

      {terms.length > 0 && total === 0 && <div className="card p-10 text-center text-gray-600">Sin resultados para “{q}”.</div>}

      <Section title="Trabajadores" count={found.workers.length}>
        <p className="px-4 text-xs text-gray-500">Información confidencial: la consulta queda registrada en la bitácora.</p>
        <table className="mt-2 w-full min-w-[860px]">
          <thead className="border-y border-gray-100"><tr><th className="th">Trabajador</th><th className="th">Empresa · evaluación</th><th className="th">Área y puesto</th><th className="th">Respondió</th><th className="th">Calificación</th><th className="th">Guía I</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {found.workers.map((w) => (
              <tr key={w.rid}>
                <td className="td"><Link href={`/admin/evaluaciones/${w.evalId}/confidencial/${w.rid}`} className="font-medium text-brand-700 hover:underline">{w.name}</Link>
                  <div className="text-xs text-gray-400">Folio {folioOf(w.rid)} · ver ficha →</div></td>
                <td className="td text-sm">{w.company}<div className="text-xs text-gray-500">{w.evalName}{w.workCenter ? ` · ${w.workCenter}` : ""}</div></td>
                <td className="td text-sm">{w.area ?? "—"}<div className="text-xs text-gray-500">{w.position ?? ""}</div></td>
                <td className="td whitespace-nowrap text-sm tabular-nums">{fmt(w.at)}</td>
                <td className="td text-sm tabular-nums"><span className="mr-2">{w.score}</span><LevelBadge level={w.level as Level} /></td>
                <td className={`td text-sm ${w.atsRequires ? "font-semibold text-red-600" : ""}`}>{w.atsRequires ? "Requiere valoración" : w.atsEvent ? "Vivió ATS" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Empresas" count={found.companies.length}>
        <ul className="divide-y divide-gray-100 pb-2">
          {found.companies.map((c) => (
            <li key={c.id} className="px-4 py-2.5"><Link href={`/admin/empresas/${c.id}`} className="font-medium text-brand-700 hover:underline">{c.name}</Link>
              <span className="ml-2 text-xs text-gray-500">{[c.rfc, c.sector].filter(Boolean).join(" · ")}</span></li>
          ))}
        </ul>
      </Section>

      <Section title="Centros de trabajo" count={found.workplaces.length}>
        <ul className="divide-y divide-gray-100 pb-2">
          {found.workplaces.map((w) => (
            <li key={w.id} className="px-4 py-2.5"><Link href={`/admin/centros/${w.id}`} className="font-medium text-brand-700 hover:underline">{w.name}</Link>
              <span className="ml-2 text-xs text-gray-500">{[w.company, w.address].filter(Boolean).join(" · ")}</span></li>
          ))}
        </ul>
      </Section>

      <Section title="Evaluaciones" count={found.evaluations.length}>
        <ul className="divide-y divide-gray-100 pb-2">
          {found.evaluations.map((e) => (
            <li key={e.id} className="px-4 py-2.5"><Link href={`/admin/evaluaciones/${e.id}`} className="font-medium text-brand-700 hover:underline">{e.name}</Link>
              <span className="ml-2 text-xs text-gray-500">{e.company} · {e.workplace} · {STATUS[e.status]} · {fmt(e.createdAt)}</span></li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
