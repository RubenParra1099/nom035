import Help from "@/components/ui/Help";
import EvalHeader from "@/components/EvalHeader";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canEdit, canSeeCompany, requireUser, isClient } from "@/lib/auth";
import { GUIDES, LEVEL_LABEL, type Level } from "@/lib/nom035/guides";
import { aggregate, scoreWorker } from "@/lib/nom035/score";
import { INTERVENTIONS } from "@/lib/nom035/interventions";
import { applicationOf, applicationsOf } from "@/lib/results";
import { periodName } from "@/lib/period";
import AppPicker from "@/components/AppPicker";
import { Drawer, Pill, SaveButton } from "@/components/ui/forms";
import ConfirmButton from "@/components/ConfirmButton";
import { addAction, deleteAction, setActionDone } from "../../../gestion-actions";

const HEX: Record<Level, string> = { NULO: "var(--lv-nulo)", BAJO: "var(--lv-bajo)", MEDIO: "var(--lv-medio)", ALTO: "var(--lv-alto)", MUY_ALTO: "var(--lv-muyalto)" };
const INK: Record<Level, string> = { NULO: "var(--lv-nulo-ink)", BAJO: "var(--lv-bajo-ink)", MEDIO: "var(--lv-medio-ink)", ALTO: "var(--lv-alto-ink)", MUY_ALTO: "var(--lv-muyalto-ink)" };

export default async function ProgramPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ app?: string }> }) {
  const { id } = await params;
  const { app } = await searchParams;
  const s = await requireUser();
  const ev = await db.query.evaluations.findFirst({ where: eq(schema.evaluations.id, id), with: { workplace: { with: { company: true } } } });
  if (!ev || !canSeeCompany(s, ev.workplace.companyId)) notFound();
  const edit = canEdit(s);
  const g = GUIDES[ev.guide];
  const all = await db.query.responses.findMany({ where: eq(schema.responses.evaluationId, id) });
  // Aplicación (mes) elegida: los dominios prioritarios salen solo de sus respuestas
  const apps = applicationsOf(all);
  const sel = app && apps.some(([k]) => k === app) ? app : undefined;
  const rows = sel ? all.filter((r) => applicationOf(r) === sel) : all;
  const shownName = periodName(ev.name, sel ? [sel] : undefined);
  const agg = rows.length ? aggregate(ev.guide, rows.map((r) => scoreWorker(ev.guide, r.items as Record<number, number | null>))) : null;
  const actions = await db.query.planActions.findMany({ where: eq(schema.planActions.evaluationId, id), orderBy: [asc(schema.planActions.dueDate)] });
  const today = new Date().toISOString().slice(0, 10);
  const due90 = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  const priority = agg ? agg.domains.filter((d) => ["MEDIO", "ALTO", "MUY_ALTO"].includes(d.level)).sort((a, b) => b.mean / g.domainCuts[b.name][3] - a.mean / g.domainCuts[a.name][3]) : [];
  const dueActs = actions.filter((a) => a.dueDate <= today);
  const onTime = dueActs.filter((a) => a.doneAt && a.doneAt <= a.dueDate).length;
  const cpi = dueActs.length ? Math.round((onTime / dueActs.length) * 100) : null;
  const done = actions.filter((a) => a.doneAt).length;
  const has = (d: string, a: string) => actions.some((x) => x.domain === d && x.action === a);

  return (
    <div className="space-y-6">
      <EvalHeader ev={{ id: ev.id, name: ev.name, guide: ev.guide, includeGuideI: ev.includeGuideI, workplaceId: ev.workplaceId, workplaceName: ev.workplace.name, companyId: ev.workplace.companyId, companyName: ev.workplace.company.name }}
        active="programa" canSeeConfidential={!isClient(s)} title={sel ? `Programa de intervención · ${shownName}` : "Programa de intervención"}
        subtitle="Numeral 8.4: acciones, responsables, fechas y control de avances. Alimenta los indicadores CPI y EDI." />
      <AppPicker path={`/admin/evaluaciones/${id}/programa`} apps={apps} current={sel} />

      <div className="grid gap-4 sm:grid-cols-4">
        {[["Acciones", actions.length], ["Concluidas", done], ["Vencidas sin concluir", dueActs.filter((a) => !a.doneAt).length], ["Cumplimiento a tiempo (CPI)", cpi === null ? "—" : `${cpi}%`]].map(([l, v]) => (
          <div key={String(l)} className="card p-4"><div className="text-xs text-gray-500">{l}</div><div className="text-2xl font-bold tabular-nums">{v}</div></div>
        ))}
      </div>

      {edit && priority.length > 0 && (
        <section className="card space-y-3 p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">Acciones sugeridas por dominio prioritario<Help id="pr.sugeridas" /></h2>
          <p className="text-sm text-gray-500">Dominios en nivel medio o superior. Agrega una sugerencia con un clic (fecha compromiso a 90 días; puedes editarla después eliminando y volviendo a crear).</p>
          {priority.map((d) => (
            <div key={d.name} className="rounded-lg border border-gray-200 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ background: HEX[d.level], color: INK[d.level] }}>{LEVEL_LABEL[d.level]}</span>
                {d.name} <span className="font-normal text-gray-500">· {d.mean.toFixed(1)} pts</span>
              </div>
              <ul className="space-y-1.5">
                {INTERVENTIONS[d.name].actions.map((a) => (
                  <li key={a} className="flex items-start justify-between gap-3 text-sm">
                    <span className="text-gray-700">{a}</span>
                    {has(d.name, a) ? <span className="shrink-0 text-xs text-green-700">En el programa ✓</span> : (
                      <form action={addAction} className="shrink-0">
                        <input type="hidden" name="evaluationId" value={id} /><input type="hidden" name="domain" value={d.name} />
                        <input type="hidden" name="action" value={a} /><input type="hidden" name="dueDate" value={due90} />
                        <button className="text-xs font-medium text-brand-700 hover:underline">+ Agregar</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {actions.length > 0 && <Gantt actions={actions} today={today} />}

      <section className="card overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
          <div><h2 className="flex items-center gap-2 text-lg font-semibold">Acciones del programa<Help id="pr.acciones" /></h2><p className="text-sm text-gray-500">{actions.length} acciones · {actions.filter((a) => a.doneAt).length} concluidas · {actions.filter((a) => !a.doneAt && a.dueDate < today).length} vencidas</p></div>
          {edit && (
            <Drawer trigger="+ Nueva acción" title="Nueva acción" subtitle="Acción de control del programa de intervención">
              <form action={addAction} className="space-y-4">
                <input type="hidden" name="evaluationId" value={id} />
                <div><label className="label">Dominio objetivo</label>
                  <select name="domain" className="input">{Object.keys(g.domains).map((d) => <option key={d}>{d}</option>)}<option>Guía I · Acontecimientos traumáticos severos</option><option>Política de prevención</option></select></div>
                <div><label className="label">Acción</label><textarea name="action" rows={3} className="input" required placeholder="Qué se hará, en concreto" /></div>
                <div><label className="label">Área</label><select name="area" className="input" defaultValue=""><option value="">Todo el centro</option>{ev.departments.map((a) => <option key={a}>{a}</option>)}</select></div>
                <div><label className="label">Responsable</label><input name="owner" className="input" placeholder="Nombre o puesto" /></div>
                <div><label className="label">Fecha compromiso</label><input type="date" name="dueDate" className="input" required defaultValue={due90} /></div>
                <div className="flex justify-end border-t border-line pt-4"><SaveButton done="Acción agregada ✓">Agregar acción</SaveButton></div>
              </form>
            </Drawer>
          )}
        </div>
        <table className="mt-3 w-full min-w-[820px]">
          <thead className="border-b border-gray-100"><tr><th className="th">Dominio</th><th className="th">Acción</th><th className="th">Área / responsable</th><th className="th">Compromiso</th><th className="th">Estado</th><th className="th"></th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {actions.map((a) => {
              const late = !a.doneAt && a.dueDate < today;
              return (
                <tr key={a.id}>
                  <td className="td text-xs text-gray-600">{a.domain}</td>
                  <td className="td">{a.action}</td>
                  <td className="td text-sm">{a.area ?? "Todo el centro"}<div className="text-xs text-gray-400">{a.owner ?? "Sin responsable"}</div></td>
                  <td className={`td whitespace-nowrap tabular-nums ${late ? "font-semibold text-red-600" : ""}`}>{a.dueDate}</td>
                  <td className="td">
                    {a.doneAt ? <Pill tone={a.doneAt <= a.dueDate ? "green" : "amber"}>{a.doneAt <= a.dueDate ? "A tiempo" : "Con retraso"}</Pill> : late ? <Pill tone="red">Vencida</Pill> : <Pill tone="blue">En curso</Pill>}
                    {a.doneAt && <div className="mt-0.5 text-xs text-gray-500">Concluida {a.doneAt}</div>}
                  </td>
                  <td className="td">
                    {edit && (
                      <div className="flex items-center justify-end gap-3">
                        <Drawer trigger={a.doneAt ? "Editar cierre" : "Marcar concluida"} triggerClass="whitespace-nowrap text-sm font-medium text-brand-700 hover:underline" title="Conclusión de la acción" subtitle={a.action}>
                          <form action={setActionDone} className="space-y-4">
                            <input type="hidden" name="id" value={a.id} />
                            <div><label className="label">Fecha de conclusión</label><input type="date" name="doneAt" defaultValue={a.doneAt ?? today} className="input" /></div>
                            <p className="text-xs text-gray-500">Compromiso: {a.dueDate}. Deje la fecha vacía para marcarla de nuevo como pendiente.</p>
                            <div className="flex justify-end border-t border-line pt-4"><SaveButton>Guardar</SaveButton></div>
                          </form>
                        </Drawer>
                        <form action={deleteAction}><input type="hidden" name="id" value={a.id} /><ConfirmButton className="text-xs text-red-600 hover:underline" message="¿Eliminar esta acción?">Eliminar</ConfirmButton></form>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {actions.length === 0 && <tr><td colSpan={6} className="td text-gray-500">Aún no hay acciones registradas.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/* Cronograma (Gantt) del programa: de la fecha de alta a la fecha compromiso, con la conclusión marcada */
function Gantt({ actions, today }: { actions: { id: string; action: string; domain: string; owner: string | null; dueDate: string; doneAt: string | null; createdAt: Date }[]; today: string }) {
  const day = (d: string) => Date.parse(d) / 86400000;
  const rows = actions.map((a) => ({ ...a, start: a.createdAt.toISOString().slice(0, 10) }));
  const min = Math.min(...rows.map((r) => day(r.start)), day(today)) - 3;
  const max = Math.max(...rows.map((r) => Math.max(day(r.dueDate), r.doneAt ? day(r.doneAt) : 0)), day(today)) + 7;
  const pos = (d: string) => `${((day(d) - min) / (max - min)) * 100}%`;
  const months: { label: string; at: string }[] = [];
  const c = new Date(min * 86400000); c.setUTCDate(1); c.setUTCMonth(c.getUTCMonth() + 1);
  while (c.getTime() / 86400000 < max) { months.push({ label: c.toLocaleDateString("es-MX", { month: "short", year: "2-digit", timeZone: "UTC" }), at: c.toISOString().slice(0, 10) }); c.setUTCMonth(c.getUTCMonth() + 1); }
  const status = (r: (typeof rows)[number]) => r.doneAt ? (r.doneAt <= r.dueDate ? { c: "var(--risk-0)", t: "Concluida a tiempo" } : { c: "var(--lv-medio)", t: "Concluida con retraso" })
    : r.dueDate < today ? { c: "var(--lv-muyalto)", t: "Vencida" } : { c: "var(--brand)", t: "En curso" };
  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div><h2 className="flex items-center gap-2 text-lg font-semibold">Cronograma<Help id="pr.cronograma" /></h2><p className="text-sm text-gray-500">Cada barra va de la fecha de alta a la fecha compromiso; el rombo marca la conclusión.</p></div>
        <div className="flex flex-wrap gap-3 text-xs text-gray-600">
          {[["var(--brand)", "En curso"], ["var(--risk-0)", "A tiempo"], ["var(--lv-medio)", "Con retraso"], ["var(--lv-muyalto)", "Vencida"]].map(([col, l]) =>
            <span key={l} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: col }} />{l}</span>)}
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[760px]">
          <div className="grid grid-cols-[minmax(0,18rem)_1fr] gap-3">
            <div />
            <div className="relative h-5 text-[11px] text-gray-500">
              {months.map((m) => <span key={m.at} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: pos(m.at) }}>{m.label}</span>)}
            </div>
          </div>
          {rows.map((r) => {
            const st = status(r);
            return (
              <div key={r.id} className="grid grid-cols-[minmax(0,18rem)_1fr] items-center gap-3 border-t border-line py-1.5">
                <div className="min-w-0 text-sm"><div className="truncate text-ink" title={r.action}>{r.action}</div><div className="truncate text-[11px] text-gray-500">{r.domain}{r.owner ? ` · ${r.owner}` : ""}</div></div>
                <div className="relative h-6" title={`${st.t} · compromiso ${r.dueDate}${r.doneAt ? ` · concluida ${r.doneAt}` : ""}`}>
                  {months.map((m) => <span key={m.at} className="absolute inset-y-0 w-px bg-gray-100" style={{ left: pos(m.at) }} />)}
                  <span className="absolute inset-y-0 w-0.5 bg-gray-800" style={{ left: pos(today) }} />
                  <span className="absolute top-1.5 h-3 rounded" style={{ left: pos(r.start), width: `max(4px, calc(${pos(r.dueDate)} - ${pos(r.start)}))`, background: st.c, opacity: r.doneAt ? 0.55 : 0.9 }} />
                  {r.doneAt && <span className="absolute top-1 h-4 w-4 -translate-x-1/2 rotate-45 rounded-sm border-2" style={{ left: pos(r.doneAt), background: st.c, borderColor: "var(--surface)" }} />}
                </div>
              </div>
            );
          })}
          <p className="mt-2 text-xs text-gray-500">Línea vertical oscura: hoy ({today}).</p>
        </div>
      </div>
    </section>
  );
}
