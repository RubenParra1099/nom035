"use client";
import Help from "@/components/ui/Help";
import type { HelpId } from "@/lib/help";
import Link from "next/link";
import { useMemo, useState } from "react";
import { textMatch } from "@/lib/text";
import { LEVEL_LABEL, type Level } from "@/lib/nom035/guides";
import CompanyActions from "@/components/CompanyActions";

export type PortfolioRow = {
  id: string; name: string; sector: string | null; rfc: string | null; contact: string | null; headcount: number | null; centros: number; trabajadores: number;
  evaluaciones: number; openEvals: number; respuestas: number; avance: number | null;
  latest: { name: string; date: string } | null; worstLevel: string | null; hiPct: number | null; meanFinal: number | null;
  atsPend: number; alertsCrit: number; alertsTotal: number;
};
const LV: Record<Level, [string, string]> = {
  NULO: ["var(--lv-nulo)", "var(--lv-nulo-ink)"], BAJO: ["var(--lv-bajo)", "var(--lv-bajo-ink)"], MEDIO: ["var(--lv-medio)", "var(--lv-medio-ink)"],
  ALTO: ["var(--lv-alto)", "var(--lv-alto-ink)"], MUY_ALTO: ["var(--lv-muyalto)", "var(--lv-muyalto-ink)"],
};
const RANK = ["NULO", "BAJO", "MEDIO", "ALTO", "MUY_ALTO"];
type SortKey = "riesgo" | "nombre" | "alertas" | "avance" | "reciente";
/** Filtro rápido de los recuadros de arriba: qué empresas aportan a cada cifra. */
type Quick = "" | "respuestas" | "abiertas" | "ats" | "criticas";
const QUICK: Record<Exclude<Quick, "">, { label: string; test: (r: PortfolioRow) => boolean }> = {
  respuestas: { label: "con respuestas", test: (r) => r.respuestas > 0 },
  abiertas: { label: "con capturas abiertas", test: (r) => r.openEvals > 0 },
  ats: { label: "con casos de Guía I sin canalizar", test: (r) => r.atsPend > 0 },
  criticas: { label: "con alertas críticas", test: (r) => r.alertsCrit > 0 },
};

export default function Portfolio({ rows, canEdit = false, canDelete = false }: { rows: PortfolioRow[]; canEdit?: boolean; canDelete?: boolean }) {
  const [q, setQ] = useState("");
  const [sector, setSector] = useState("");
  const [level, setLevel] = useState("");
  const [sort, setSort] = useState<SortKey>("riesgo");
  const [quick, setQuick] = useState<Quick>("");
  const sectors = useMemo(() => [...new Set(rows.map((r) => r.sector).filter(Boolean) as string[])].sort(), [rows]);
  const shown = rows
    .filter((r) => textMatch(q, r.name, r.rfc) && (!quick || QUICK[quick].test(r)) && (!sector || r.sector === sector) && (!level || r.worstLevel === level || (level === "SIN" && !r.worstLevel)))
    .sort((a, b) => sort === "nombre" ? a.name.localeCompare(b.name, "es")
      : sort === "alertas" ? b.alertsCrit - a.alertsCrit || b.alertsTotal - a.alertsTotal
      : sort === "avance" ? (a.avance ?? 101) - (b.avance ?? 101)
      : sort === "reciente" ? (b.latest?.date ?? "").localeCompare(a.latest?.date ?? "")
      : RANK.indexOf(b.worstLevel ?? "") - RANK.indexOf(a.worstLevel ?? "") || (b.hiPct ?? -1) - (a.hiPct ?? -1));
  const levels = RANK.filter((l) => rows.some((r) => r.worstLevel === l));
  const sum = (f: (r: PortfolioRow) => number) => rows.reduce((t, r) => t + f(r), 0);
  const crit = sum((r) => r.alertsCrit), ats = sum((r) => r.atsPend);
  const tiles: { k: Quick; label: string; value: string | number; desc: string; tone: string; help: HelpId }[] = [
    { k: "", label: "Empresas", value: rows.length, desc: `${sum((r) => r.centros)} centros de trabajo`, tone: "", help: "cartera.empresas" },
    { k: "respuestas", label: "Respuestas", value: sum((r) => r.respuestas).toLocaleString("es-MX"), desc: "en la última evaluación de cada centro", tone: "", help: "cartera.respuestas" },
    { k: "abiertas", label: "Capturas abiertas", value: sum((r) => r.openEvals), desc: "evaluaciones recibiendo respuestas", tone: "", help: "cartera.capturas" },
    { k: "ats", label: "Guía I sin canalizar", value: ats, desc: "casos que requieren valoración", tone: ats ? "text-red-600" : "", help: "cartera.guia1" },
    { k: "criticas", label: "Alertas críticas", value: crit, desc: "requieren atención hoy", tone: crit ? "text-red-600" : "", help: "cartera.criticas" },
  ];

  return (<>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      {tiles.map((t) => {
        return (
          <div key={t.label} className={`card relative p-4 transition ${t.k && quick === t.k ? "ring-2 ring-brand-600" : "hover:border-brand-600"}`}>
            <div className="flex items-center justify-between gap-1 text-xs font-medium text-gray-500">
              {/* El botón cubre todo el recuadro; la ayuda queda encima para seguir funcionando */}
              <button type="button" onClick={() => setQuick(t.k && quick !== t.k ? t.k : "")} aria-pressed={t.k ? quick === t.k : undefined}
                title={t.k ? (quick === t.k ? "Quitar filtro" : `Ver solo empresas ${QUICK[t.k as Exclude<Quick, "">].label}`) : "Ver todas las empresas"}
                className="text-left after:absolute after:inset-0 after:content-['']">{t.label}</button>
              <span className="relative z-10"><Help id={t.help} /></span>
            </div>
            <div className={`mt-1 text-2xl font-semibold tabular-nums text-ink ${t.tone}`}>{t.value}</div>
            <div className="text-[11px] text-gray-500">{t.k && quick === t.k ? "Filtrando la tabla · clic para quitar" : t.desc}</div>
          </div>
        );
      })}
    </div>
    <section className="card overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        <input className="input max-w-xs" placeholder="Buscar empresa o RFC…" value={q} onChange={(e) => setQ(e.target.value)} />
        {sectors.length > 0 && (
          <select className="input w-auto" value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Giro">
            <option value="">Todos los giros</option>{sectors.map((x) => <option key={x}>{x}</option>)}
          </select>
        )}
        <div className="flex flex-wrap gap-1.5">
          {[["", "Todos"], ...levels.map((l) => [l, LEVEL_LABEL[l as Level]])].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setLevel(k)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${level === k ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : "border-line text-gray-600 hover:border-gray-400"}`}>
              {k && <span className="h-2.5 w-2.5 rounded-full" style={{ background: LV[k as Level][0] }} />}{l}
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-sm text-gray-600">Ordenar
          <select className="input w-auto py-1.5" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="riesgo">Mayor riesgo</option><option value="alertas">Más alertas</option><option value="avance">Menor avance</option>
            <option value="reciente">Evaluación más reciente</option><option value="nombre">Nombre</option>
          </select>
        </label>
        <Help id="cartera.tabla" />
      </div>
      {quick && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-50 px-4 py-2 text-sm text-brand-700">
          Mostrando solo empresas {QUICK[quick].label} ({shown.length})
          <button type="button" onClick={() => setQuick("")} className="font-medium underline">Ver todas</button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px]">
          <thead className="border-b border-line bg-surface-2"><tr>
            <th className="th">Empresa</th><th className="th">Centros</th><th className="th">Último resultado</th><th className="th">Alto+</th>
            <th className="th w-44">Avance de captura</th><th className="th text-center">Guía I</th><th className="th text-center">Alertas</th>{canEdit && <th className="th text-right">Acciones</th>}
          </tr></thead>
          <tbody className="divide-y divide-gray-100">
            {shown.map((r) => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="td"><Link href={`/admin/empresas/${r.id}`} className="font-semibold text-brand-700 hover:underline">{r.name}</Link>
                  <div className="text-xs text-gray-500">
                    {r.sector ? <button type="button" onClick={() => setSector(sector === r.sector ? "" : r.sector!)} title="Filtrar por este giro"
                      className={`hover:text-brand-700 hover:underline ${sector === r.sector ? "font-semibold text-brand-700" : ""}`}>{r.sector}</button> : "Giro sin especificar"}
                    {r.rfc && <> · {r.rfc}</>}
                  </div></td>
                <td className="td text-sm text-gray-700">{r.centros}<div className="text-xs text-gray-500">{r.trabajadores.toLocaleString("es-MX")} trab.</div></td>
                <td className="td">
                  {r.worstLevel ? (
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => setLevel(level === r.worstLevel ? "" : r.worstLevel!)} title="Filtrar por este nivel"
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold hover:ring-1 hover:ring-brand-600" style={{ background: LV[r.worstLevel as Level][0], color: LV[r.worstLevel as Level][1] }}>{LEVEL_LABEL[r.worstLevel as Level]}</button>
                      <span className="text-sm tabular-nums text-ink">{r.meanFinal?.toFixed(1)}</span>
                    </div>
                  ) : <span className="text-sm text-gray-400">{r.latest ? "Sin datos suficientes" : "Sin evaluaciones"}</span>}
                  {r.latest && <div className="mt-0.5 text-xs text-gray-500">{r.latest.name} · {r.latest.date}</div>}
                </td>
                <td className="td text-sm tabular-nums">{r.hiPct === null ? <span className="text-gray-400">—</span> : <b className={r.hiPct >= 30 ? "text-red-600" : "text-ink"}>{Math.round(r.hiPct)}%</b>}</td>
                <td className="td">
                  {r.avance === null ? <span className="text-sm text-gray-400">—</span> : (<>
                    <div className="flex justify-between text-xs text-gray-500"><span>{r.respuestas} resp.</span><span className="font-semibold text-ink">{r.avance}%</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-gray-200"><div className={`h-1.5 rounded-full ${r.avance >= 100 ? "bg-green-600" : "bg-brand-600"}`} style={{ width: `${r.avance}%` }} /></div>
                    {r.openEvals > 0 && <div className="mt-0.5 text-[11px] text-green-700">{r.openEvals} {r.openEvals === 1 ? "captura abierta" : "capturas abiertas"}</div>}
                  </>)}
                </td>
                <td className="td text-center">{r.atsPend ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">{r.atsPend} sin canalizar</span> : <span className="text-gray-400">—</span>}</td>
                <td className="td text-center">
                  {r.alertsTotal ? <Link href="/admin/alertas" className="inline-flex items-center gap-1 text-sm hover:underline">
                    {r.alertsCrit > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">{r.alertsCrit}</span>}
                    <span className="text-gray-700">{r.alertsTotal}</span></Link> : <span className="text-gray-400">—</span>}
                </td>
                {canEdit && <td className="td whitespace-nowrap text-right">
                  <CompanyActions compact canDelete={canDelete} c={{ id: r.id, name: r.name, rfc: r.rfc, contact: r.contact, sector: r.sector, headcount: r.headcount, centros: r.centros, evaluaciones: r.evaluaciones, respuestas: null }} />
                </td>}
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={canEdit ? 8 : 7} className="td py-8 text-center text-gray-500">{rows.length ? "Ninguna empresa coincide con los filtros." : "Aún no hay empresas. Cree la primera con “+ Nuevo cliente”."}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-4 py-2 text-xs text-gray-500">Último resultado: el nivel más alto entre las evaluaciones más recientes de los centros de la empresa (con al menos 5 respuestas). Alto+: % de trabajadores en nivel alto o muy alto.</p>
    </section>
  </>);
}
