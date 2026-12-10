import Help from "@/components/ui/Help";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canEdit, canSeeCompany, requireUser, isClient } from "@/lib/auth";
import { requiredGuide, sampleSize } from "@/lib/nom035/score";
import { deleteApplication, deleteEvaluation, deleteImportedResponses, renameApplication, setEvaluationStatus, updateEvaluation } from "../../actions";
import { applicationOf } from "@/lib/results";
import Importer from "./Importer";
import PdfImporter from "./PdfImporter";
import DistributeMonths from "./DistributeMonths";
import EvalHeader from "@/components/EvalHeader";
import ChipsInput from "@/components/ui/ChipsInput";
import { SaveButton } from "@/components/ui/forms";
import ConfirmButton from "@/components/ConfirmButton";
import CopyField from "@/components/CopyField";

export default async function EvaluationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireUser();
  const ev = await db.query.evaluations.findFirst({
    where: eq(schema.evaluations.id, id),
    with: { workplace: { with: { company: true } } },
  });
  if (!ev || !canSeeCompany(s, ev.workplace.companyId)) notFound();
  const [stats] = await db.select({
    total: sql<number>`count(*)::int`,
    online: sql<number>`count(*) filter (where ${schema.responses.source} = 'EN_LINEA')::int`,
    imported: sql<number>`count(*) filter (where ${schema.responses.source} = 'IMPORTACION')::int`,
    ats: sql<number>`count(*) filter (where ${schema.responses.atsRequires})::int`,
  }).from(schema.responses).where(eq(schema.responses.evaluationId, id));

  // Aplicaciones (origen o lote importado + mes), las mismas que filtra el tablero
  const appRows = await db.select({ source: schema.responses.source, batch: schema.responses.batch, submittedAt: schema.responses.submittedAt, ats: schema.responses.atsRequires })
    .from(schema.responses).where(eq(schema.responses.evaluationId, id));
  const apps = new Map<string, { source: "EN_LINEA" | "IMPORTACION"; batch: string | null; n: number; ats: number; from: Date; to: Date }>();
  for (const r of appRows) {
    const k = applicationOf(r);
    const a = apps.get(k) ?? { source: r.source, batch: r.batch, n: 0, ats: 0, from: r.submittedAt, to: r.submittedAt };
    a.n++; if (r.ats) a.ats++;
    if (r.submittedAt < a.from) a.from = r.submittedAt;
    if (r.submittedAt > a.to) a.to = r.submittedAt;
    apps.set(k, a);
  }
  const appList = [...apps].sort((a, b) => a[1].from.getTime() - b[1].from.getTime());
  const confPath = `/admin/evaluaciones/${id}/confidencial`;
  const appHref = (label: string, req = false) => `${confPath}?${new URLSearchParams({ app: label, ...(req ? { req: "1" } : {}) })}`;
  const dashHref = (label: string) => `/admin/evaluaciones/${id}/indicadores?${new URLSearchParams({ f: `aplicacion:${encodeURIComponent(label)}` })}`;
  const seeAnswers = !isClient(s);
  const day = (d: Date) => d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Mexico_City" });

  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const url = `${base}/e/${ev.token}`;
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 220 });
  const N = ev.headcount ?? ev.workplace.headcount;
  const target = ev.guide === "GUIA_III" ? sampleSize(N) : N;
  const pct = target ? Math.min(100, Math.round((stats.total / target) * 100)) : 0;
  const rg = requiredGuide(N);
  const edit = canEdit(s);
  const statusLabel = { BORRADOR: "Borrador (no recibe respuestas)", ABIERTA: "Abierta", CERRADA: "Cerrada" }[ev.status];

  return (
    <div className="space-y-6">
      <EvalHeader ev={{ id: ev.id, name: ev.name, guide: ev.guide, includeGuideI: ev.includeGuideI, workplaceId: ev.workplaceId, workplaceName: ev.workplace.name, companyId: ev.workplace.companyId, companyName: ev.workplace.company.name }}
        active="evaluacion" canSeeConfidential={!isClient(s)} subtitle="Captura de respuestas, enlace del cuestionario e importación" />
      {rg && rg !== ev.guide && (
        <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
          Con {N} trabajadores corresponde aplicar la {rg === "GUIA_III" ? "Guía III" : "Guía II"}.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-4">
        <div className="card p-4"><div className="text-xs text-gray-500">Respuestas</div><div className="text-3xl font-semibold">{stats.total}</div>
          <div className="text-xs text-gray-500">{stats.online} en línea · {stats.imported} importadas</div></div>
        <div className="card p-4 md:col-span-2"><div className="text-xs text-gray-500">
          {ev.guide === "GUIA_III" ? `Avance contra la muestra mínima (${target} de ${N} trabajadores)` : `Avance contra el total de trabajadores (${N})`} <Help id="ev.avance" /></div>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-brand-600" style={{ width: `${pct}%` }} /></div>
          <div className="mt-1 text-sm">{pct}%</div></div>
        <div className="card p-4"><div className="text-xs text-gray-500">Guía I · requieren valoración clínica</div>
          <div className="text-3xl font-semibold text-red-600">{stats.ats}</div></div>
      </div>

      {appList.length > 0 && (
        <section className="card overflow-x-auto p-5">
          <h2 className="font-semibold">Aplicaciones</h2>
          <p className="text-xs text-gray-500">Respuestas agrupadas por origen (en línea o lote importado) y mes.{seeAnswers ? " Haga clic en una aplicación para ver sus encuestas, o en “requieren valoración” para ver solo esos casos." : ""} En el tablero se filtran con “Aplicación”.</p>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-3">Aplicación</th><th className="pr-3">Fechas de respuesta</th><th className="pr-3 text-right">Respuestas</th><th className="pr-3 text-right">Guía I</th>{edit && <th />}</tr></thead>
            <tbody>
              {appList.map(([label, a]) => (
                <tr key={label} className="border-t border-gray-100 align-top">
                  <td className="py-2 pr-3 font-medium">{seeAnswers ? <Link href={appHref(label)} className="text-brand-700 hover:underline">{label}</Link> : label}
                    <Link href={dashHref(label)} className="ml-2 text-xs font-normal text-brand-700 hover:underline">Indicadores →</Link><div className="text-xs font-normal text-gray-500">{a.source === "EN_LINEA" ? "Cuestionario en línea" : a.batch ? "Importación" : "Importación sin lote (anterior a esta función)"}</div></td>
                  <td className="py-2 pr-3">{day(a.from) === day(a.to) ? day(a.from) : `${day(a.from)} – ${day(a.to)}`}</td>
                  <td className="py-2 pr-3 text-right">{a.n}</td>
                  <td className="py-2 pr-3 text-right">{a.ats ? (seeAnswers ? <Link href={appHref(label, true)} className="text-red-600 hover:underline">{a.ats} requieren valoración</Link> : <span className="text-red-600">{a.ats} requieren valoración</span>) : "—"}</td>
                  {edit && (
                    <td className="py-2">
                      {a.source === "IMPORTACION" && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <form action={renameApplication} className="flex gap-1">
                            <input type="hidden" name="id" value={id} /><input type="hidden" name="app" value={label} />
                            <input name="label" className="input w-56" defaultValue={a.batch ?? ""} placeholder="Nombre del lote, p. ej. Grupo 1" aria-label="Nombre del lote" />
                            <button className="btn-secondary">Renombrar</button>
                          </form>
                          <form action={deleteApplication}>
                            <input type="hidden" name="id" value={id} /><input type="hidden" name="app" value={label} />
                            <ConfirmButton className="btn-danger" message={`¿Eliminar las ${a.n} respuestas de “${label}”? No se puede deshacer.`}>Eliminar</ConfirmButton>
                          </form>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {edit && stats.total > 0 && <DistributeMonths evaluationId={id} total={stats.total} />}

      <div className="flex flex-wrap gap-3">
        <Link className="btn-primary" href={`/admin/evaluaciones/${id}/indicadores`}>Abrir tablero e indicadores →</Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-3 p-5">
          <h2 className="flex items-center gap-2 font-semibold">Enlace del cuestionario<Help id="ev.enlace" /></h2>
          <p className="text-sm text-gray-600">Estado: <b>{statusLabel}</b></p>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="Código QR del cuestionario" className="h-44 w-44 rounded-lg border" />
            <div className="min-w-0 flex-1 space-y-3">
              <CopyField value={url} />
              <Link href={`/admin/evaluaciones/${id}/qr`} className="btn-secondary">⬇ Hoja con QR (PDF o imagen)</Link>
              <a href={url} target="_blank" className="text-sm text-brand-700 hover:underline">Abrir cuestionario ↗</a>
              {edit && (
                <div className="flex flex-wrap gap-2">
                  {(["ABIERTA", "CERRADA", "BORRADOR"] as const).filter((x) => x !== ev.status).map((st) => (
                    <form key={st} action={setEvaluationStatus}>
                      <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={st} />
                      <button className="btn-secondary">{st === "ABIERTA" ? "Abrir captura" : st === "CERRADA" ? "Cerrar captura" : "Pasar a borrador"}</button>
                    </form>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {edit && (
          <section className="card space-y-3 p-5">
            <h2 className="flex items-center gap-2 font-semibold">Subir respuestas desde Excel<Help id="ev.excel" /></h2>
            <p className="text-sm text-gray-600">Acepta la plantilla de captura o el Excel/CSV exportado de Google Forms (como “NOM-035 MADRE 72/46”). Se detectan los reactivos por su número, se valida la guía y se recalcula todo con las reglas oficiales.</p>
            <Importer evaluationId={id} guide={ev.guide} existing={stats.imported} name={ev.name} departments={ev.departments} positions={ev.positions} includeGuideI={ev.includeGuideI} />
            <div className="space-y-2 border-t border-gray-200 pt-3">
              <h3 className="text-sm font-semibold text-ink">Subir PDF de otra plataforma</h3>
              <p className="text-sm text-gray-600">Un PDF por trabajador: 002-NNNNNNN.pdf (Guía III) y 003-NNNNNNN.pdf (Guía I) del mismo folio. Se leen las respuestas marcadas y se comparan con la calificación impresa antes de importar.</p>
              <PdfImporter evaluationId={id} guide={ev.guide} existing={stats.imported} />
            </div>
            {stats.imported > 0 && (
              <form action={deleteImportedResponses}>
                <input type="hidden" name="id" value={id} />
                <ConfirmButton className="btn-danger" message={`¿Eliminar las ${stats.imported} respuestas importadas?`}>Eliminar respuestas importadas</ConfirmButton>
              </form>
            )}
          </section>
        )}
      </div>

      {edit && (
        <form action={updateEvaluation} className="card space-y-4 p-5">
          <input type="hidden" name="id" value={id} />
          <div><h2 className="flex items-center gap-2 font-semibold text-ink">Configuración<Help id="ev.config" /></h2><p className="text-xs text-gray-500">Las áreas y puestos son las opciones del cuestionario y los filtros del tablero.</p></div>
          <div className="max-w-md"><label className="label">Nombre</label><input name="name" defaultValue={ev.name} className="input" required minLength={2} /></div>
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="label">Áreas del centro</span>
              <Link href={`/admin/empresas/${ev.workplace.companyId}?tab=estructura#centro-${ev.workplaceId}`} className="text-xs font-medium text-brand-700 hover:underline">✎ Editar en Estructura</Link></div>
            <div className="flex flex-wrap gap-1.5">{ev.departments.length ? ev.departments.map((d) => <span key={d} className="rounded-full bg-brand-50 px-2.5 py-1 text-sm text-brand-700">{d}{ev.areaHeadcount?.[d] != null && <span className="ml-1 text-xs text-gray-500">· {ev.areaHeadcount[d]}</span>}</span>) : <span className="text-sm text-gray-500">Sin áreas</span>}</div>
            <p className="mt-1 text-xs text-gray-500">{ev.status === "CERRADA" ? "Evaluación cerrada: conserva las áreas del día en que se creó." : "Se toman de la Estructura del centro; los cambios ahí se aplican a esta evaluación mientras no esté cerrada."}</p>
          </div>
          <div><label className="label">Tipos de puesto</label><ChipsInput name="positions" initial={ev.positions} placeholder="Ej. Operativo, Supervisor" /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="includeGuideI" defaultChecked={ev.includeGuideI} /> Incluir Guía I (acontecimientos traumáticos severos)</label>
          <div className="flex justify-end border-t border-line pt-4"><SaveButton>Guardar cambios</SaveButton></div>
        </form>
      )}

      {s.role === "SUPERADMIN" && (
        <section className="rounded-xl border border-red-200 p-5">
          <h2 className="text-sm font-semibold text-red-700">Eliminar evaluación</h2>
          <p className="mt-1 text-sm text-gray-600">Se borran sus {stats.total} respuestas, el informe, el programa de intervención y los casos de Guía I. No se puede deshacer.</p>
          <form action={deleteEvaluation} className="mt-3">
            <input type="hidden" name="id" value={id} />
            <ConfirmButton className="btn-danger" message="¿Eliminar la evaluación y todas sus respuestas? No se puede deshacer.">Eliminar evaluación</ConfirmButton>
          </form>
        </section>
      )}
    </div>
  );
}
