"use client";
import Help from "@/components/ui/Help";
import Policies from "./Policies";
import Goals, { type GoalsData } from "./Goals";
import { recommendPolicies } from "@/lib/nom035/policies";
import { HELP, panelHelp, type HelpId } from "@/lib/help";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { GUIDES, LEVELS, LEVEL_ACTION, LEVEL_LABEL, itemsOfDomain, type GuideId, type Level } from "@/lib/nom035/guides";
import { aggregate, sampleSize, scoreWorker, type ScoreResult } from "@/lib/nom035/score";
import { INTERVENTIONS, GUIA_I_ACTION } from "@/lib/nom035/interventions";
import ItemSheet from "./ItemSheet";
import { useCanDownload } from "@/components/Downloads";
import { PERIOD_EVENT } from "@/components/PeriodName";
import { periodName } from "@/lib/period";
import { AgePyramid, GroupForest, Trend, exportDashboard } from "./insights";
import { AtsFunnel, CorrelationMatrix, DemandControl, FinalHistogram, ItemPareto, Sparkline, Waterfall } from "./advanced";
import { meanChange, meanMoe, wilson } from "@/lib/nom035/stats";
import { computeKpis, DIM_NAMES, type InterventionData, type Kpi, type Light } from "@/lib/nom035/kpis";
import {
  BulletBar, FreqBars, Gauge, HeatCell, LEVEL_HEX, LEVEL_TEXT, LevelDonut, LevelStack, Radar, RiskDiverging, RiskLegend,
  TipProvider, fmt1, pct, riskIndex, useTip,
} from "./charts";

type Rec = { f?: string; d: Record<string, string>; it: (number | null)[]; p: Record<string, string>; g1: 0 | 1 | 2; cli: boolean | null; jefe: boolean | null };
type Prev = { id: string; name: string; n: number; final: number; categories: Record<string, number>; domains: Record<string, number>; finals: number[] };
type PrevRaw = { id: string; name: string; records: Rec[] };
type Props = {
  evaluation: { id: string; name: string; guide: GuideId; includeGuideI: boolean; company: string; workplace: string; headcount: number };
  records: Rec[];
  previous: PrevRaw[];
  intervention: InterventionData;
  areaHeadcount: Record<string, number>;
  dimensions: { key: string; label: string }[];
  minGroup: number;
  canSeeConfidential: boolean;
  goals: GoalsData;
};
type Filters = Record<string, string[]>;

const TABS = [
  { id: "resumen", label: "Resumen ejecutivo" },
  { id: "kpis", label: "KPIs y KRIs" },
  { id: "analisis", label: "Análisis avanzado" },
  { id: "dominios", label: "Categorías y dominios" },
  { id: "grupos", label: "Comparativo por grupos" },
  { id: "reactivos", label: "Reactivos" },
  { id: "guia1", label: "Guía I y entorno físico" },
  { id: "perfil", label: "Perfil de participantes" },
  { id: "politicas", label: "Políticas de mejora" },
  { id: "metas", label: "Metas y cumplimiento" },
  { id: "plan", label: "Plan de acción" },
] as const;
type TabId = (typeof TABS)[number]["id"];
/** Reseña que encabeza el PDF de cada módulo: qué mide el reporte. */
const REPORT_DESC: Record<TabId, string> = {
  resumen: "Visión general del riesgo psicosocial: calificación final del cuestionario y su nivel según la NOM-035, distribución de trabajadores por nivel, categorías y dominios con mayor riesgo, prioridades de intervención, evolución entre periodos y reactivos críticos.",
  kpis: "Indicadores clave de desempeño (KPI) y de riesgo (KRI) agrupados en cuatro dimensiones. Cada indicador muestra su valor, semáforo (en control, vigilancia o acción inmediata), margen de error al 95% y cambio contra el periodo anterior.",
  analisis: "Análisis estadístico de los resultados: qué dominios explican el cambio entre periodos, grupos en alta tensión según el modelo demanda–control, distribución de las calificaciones individuales, reactivos que concentran el 80% del riesgo (Pareto) y relación entre dominios.",
  dominios: "Semáforo de las categorías y dominios del cuestionario: calificación promedio comparada con los puntos de corte de la NOM-035, distribución de trabajadores por nivel de riesgo y perfil de riesgo por dominio.",
  grupos: "Compara el riesgo entre grupos de trabajadores (área, puesto, sexo, edad, etc.): calificación final de cada grupo con su margen de error y mapa de calor por categoría o dominio, para ubicar dónde se concentra el riesgo.",
  reactivos: "Resultado de cada pregunta del cuestionario: distribución de las respuestas según su nivel de riesgo, porcentaje de respuestas desfavorables y puntaje promedio, de mayor a menor riesgo.",
  guia1: "Resultados de la Guía I (acontecimientos traumáticos severos): trabajadores que requieren valoración clínica, resultados por grupo, seguimiento de los casos y percepción de las condiciones físicas del lugar de trabajo.",
  perfil: "Quiénes respondieron la evaluación: participación y representatividad por área contra la plantilla, pirámide de edad por sexo y características sociodemográficas y laborales de los participantes.",
  politicas: "Políticas, procedimientos, programas y capacitaciones recomendados a partir de los resultados, con el numeral de la NOM-035 que atienden, la evidencia que los justifica y el indicador y la meta para medir su efecto.",
  metas: "Seguimiento del cumplimiento de la NOM-035: índice de cumplimiento de las obligaciones, exposición estimada a multas, metas por indicador y efectividad de las políticas aplicadas.",
  plan: "Acciones que la NOM-035 exige según el nivel de riesgo obtenido y los dominios que conviene atender primero, con las acciones de control sugeridas y el nivel de intervención de cada una.",
};

const PHYS_ORDER = ["Muy Bien", "Bien", "Regular", "Mal", "Muy Mal"];
const PHYS_HEX = ["var(--risk-0)", "var(--risk-1)", "var(--risk-2)", "var(--risk-3)", "var(--risk-4)"];
const ORDINAL: Record<string, string[]> = {
  edad: ["15-19", "20-24", "25-29", "30-34", "35-39", "40-44", "45-49", "50-54", "55-59", "60-64", "65-69", "70 o más"],
  tiempoPuesto: ["Menos de 6 meses", "Entre 6 meses y 1 año", "Entre 1 y 4 años", "Entre 5 y 9 años", "Entre 10 y 14 años", "Entre 15 y 19 años", "Entre 20 y 24 años", "25 años o más"],
};
ORDINAL.experiencia = ORDINAL.tiempoPuesto;
/** Filtro por nivel de riesgo de la calificación final del trabajador (no es un dato general: se calcula de sus respuestas). */
const NIVEL = "nivel";
ORDINAL[NIVEL] = LEVELS;
const showVal = (k: string, v: string) => (k === NIVEL ? LEVEL_LABEL[v as Level] ?? v : v);
const sortVals = (key: string, vals: string[]) =>
  ORDINAL[key] ? [...vals].sort((a, b) => (ORDINAL[key].indexOf(a) + 1 || 99) - (ORDINAL[key].indexOf(b) + 1 || 99)) : [...vals].sort((a, b) => a.localeCompare(b, "es"));

function readUrl(): { f: Filters; tab: TabId; item: number | null; dom: string } {
  if (typeof window === "undefined") return { f: {}, tab: "resumen", item: null, dom: "" };
  const q = new URLSearchParams(window.location.search);
  const f: Filters = {};
  for (const part of (q.get("f") ?? "").split(";").filter(Boolean)) {
    const [k, v] = part.split(":");
    if (k && v) f[k] = v.split("|").map(decodeURIComponent);
  }
  const tab = (TABS.find((t) => t.id === q.get("tab"))?.id ?? "resumen") as TabId;
  const item = Number(q.get("item")) || null;
  return { f, tab, item, dom: q.get("dom") ?? "" };
}

export default function Dashboard(props: Props) {
  return <TipProvider><DashboardInner {...props} /></TipProvider>;
}

function DashboardInner({ evaluation, records, previous, intervention, areaHeadcount, dimensions, minGroup, canSeeConfidential, goals }: Props) {
  const downloads = useCanDownload();
  const [filters, setFilters] = useState<Filters>({});
  // Con filtro de aplicación, el nombre del reporte lleva el mes filtrado ("Evaluación general septiembre 2026")
  const shownName = periodName(evaluation.name, filters.aplicacion);
  const ev = useMemo(() => ({ ...evaluation, name: shownName }), [evaluation, shownName]);
  useEffect(() => { window.dispatchEvent(new CustomEvent(PERIOD_EVENT, { detail: shownName })); }, [shownName]);
  const g = GUIDES[ev.guide];
  const itemMap = useMemo(() => itemsOfDomain(g), [g]);
  const maxDomain = useMemo(() => Object.fromEntries(Object.entries(g.domains).map(([d, its]) => [d, its.length * 4])), [g]);
  const maxCat = useMemo(() => Object.fromEntries(Object.entries(g.categories).map(([c, ds]) => [c, ds.reduce((s, d) => s + maxDomain[d], 0)])), [g, maxDomain]);
  const scores = useMemo<ScoreResult[]>(() => records.map((r) => scoreWorker(ev.guide, Object.fromEntries(r.it.map((v, i) => [i + 1, v])))), [records, ev.guide]);

  const [tab, setTab] = useState<TabId>("resumen");
  const [compareId, setCompareId] = useState<string>(previous[0]?.id ?? "");
  const [sheet, setSheet] = useState<number | null>(null);
  // Categoría o dominio elegido en la pestaña Reactivos (las etiquetas de categoría y dominio llevan ahí)
  const [dom, setDom] = useState("");
  useEffect(() => { const u = readUrl(); setFilters(u.f); setTab(u.tab); setSheet(u.item); setDom(u.dom); }, []);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const f = Object.entries(filters).filter(([, v]) => v.length).map(([k, v]) => `${k}:${v.map(encodeURIComponent).join("|")}`).join(";");
    if (f) q.set("f", f); else q.delete("f");
    q.set("tab", tab);
    if (sheet) q.set("item", String(sheet)); else q.delete("item");
    if (dom && tab === "reactivos") q.set("dom", dom); else q.delete("dom");
    window.history.replaceState(null, "", `${window.location.pathname}?${q.toString()}`);
  }, [filters, tab, sheet, dom]);

  // Nivel de la calificación final de cada respuesta (también de periodos anteriores, calculado al vuelo)
  const levels = useMemo(() => { const m = new WeakMap<Rec, Level>(); records.forEach((r, i) => m.set(r, scores[i].finalLevel)); return m; }, [records, scores]);
  const valueOf = (r: Rec, k: string): string => {
    if (k !== NIVEL) return r.d[k];
    let l = levels.get(r);
    if (!l) { l = scoreWorker(ev.guide, Object.fromEntries(r.it.map((v, i) => [i + 1, v]))).finalLevel; levels.set(r, l); }
    return l;
  };
  const facets = useMemo(() => [...dimensions, { key: NIVEL, label: "Nivel de riesgo" }], [dimensions]);
  const labelOf = (k: string) => facets.find((d) => d.key === k)?.label ?? k;

  // Navegación desde etiquetas: cambia de pestaña y sube a la barra de pestañas
  const tabsRef = useRef<HTMLDivElement>(null);
  const go = (t: TabId) => { setTab(t); setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0); };
  const goDomain = (name: string) => { setDom(name); go("reactivos"); };
  const setLevels = (ls: Level[]) => setFilters((f) => ({ ...f, [NIVEL]: ls }));

  const match = (r: Rec, skip?: string) => Object.entries(filters).every(([k, vs]) => k === skip || !vs.length || vs.includes(valueOf(r, k)));
  const idx = useMemo(() => records.map((r, i) => (match(r) ? i : -1)).filter((i) => i >= 0), [records, filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const fRecs = idx.map((i) => records[i]);
  const fScores = idx.map((i) => scores[i]);
  const n = idx.length;
  const agg = useMemo(() => aggregate(ev.guide, fScores), [ev.guide, idx]); // eslint-disable-line react-hooks/exhaustive-deps
  // Periodo de comparación con los mismos filtros (solo si el grupo comparable tiene el mínimo de respuestas)
  const prev = useMemo<Prev | undefined>(() => {
    const pe = previous.find((p) => p.id === compareId);
    if (!pe) return undefined;
    const rs = pe.records.filter((r) => match(r));
    if (rs.length < minGroup) return undefined;
    const scs = rs.map((r) => scoreWorker(ev.guide, Object.fromEntries(r.it.map((v, i) => [i + 1, v]))));
    const a = aggregate(ev.guide, scs);
    return { id: pe.id, name: pe.name, n: a.n, final: a.final.mean, finals: scs.map((x) => x.final),
      categories: Object.fromEntries(a.categories.map((c) => [c.name, c.mean])), domains: Object.fromEntries(a.domains.map((d) => [d.name, d.mean])) };
  }, [previous, compareId, filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = Object.values(filters).some((v) => v.length);

  const toggle = (k: string, v: string) =>
    setFilters((f) => { const cur = f[k] ?? []; return { ...f, [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] }; });
  const setOnly = (k: string, v: string) => setFilters((f) => ({ ...f, [k]: [v] }));

  const enough = n >= minGroup;
  // Población de la selección (para la corrección por población finita): plantilla del centro sin filtros,
  // suma de plantillas por área si solo se filtra por área conocida; si hay otros filtros, se desconoce.
  const population: number | null = (() => {
    const act = Object.entries(filters).filter(([, v]) => v.length);
    if (!act.length) return ev.headcount || null;
    if (act.length === 1 && act[0][0] === "departamento" && act[0][1].every((a) => areaHeadcount[a] > 0)) return act[0][1].reduce((t, a) => t + areaHeadcount[a], 0);
    return null;
  })();

  const kpiArgs = () => ({ guide: ev.guide, records: fRecs, minGroup, headcount: ev.headcount, intervention, areaHeadcount, population,
    prevRecords: previous.find((p) => p.id === compareId)?.records.filter((r) => match(r)) });
  const filterText = Object.entries(filters).filter(([, v]) => v.length).map(([k, v]) => `${labelOf(k)}: ${v.map((x) => showVal(k, x)).join(", ")}`).join(" · ");
  const onExport = () => exportDashboard({ guide: ev.guide, name: ev.name, recs: fRecs, scores: fScores, kpis: computeKpis(kpiArgs()), dimensions, minGroup, filters: filterText });
  // Al imprimir o guardar como PDF, el nombre sugerido del archivo es el del módulo
  const tabLabel = TABS.find((t) => t.id === tab)?.label ?? "Tablero";
  useEffect(() => {
    let saved = "";
    const before = () => { saved = document.title; document.title = `${tabLabel} · ${ev.company} · ${ev.name}`; };
    const after = () => { if (saved) document.title = saved; };
    window.addEventListener("beforeprint", before); window.addEventListener("afterprint", after);
    return () => { window.removeEventListener("beforeprint", before); window.removeEventListener("afterprint", after); };
  }, [tabLabel, ev.company, ev.name]);
  const trend = [...previous].reverse().map((p) => ({ name: p.name, recs: p.records.filter((r) => match(r)) })).concat([{ name: ev.name, recs: fRecs }]);

  return (
    <div className="space-y-4">
      {/* Encabezado del reporte impreso: módulo y qué mide */}
      <div className="hidden border-l-4 border-brand-600 pl-3 print:block">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Reporte · {GUIDES[ev.guide].name}</div>
        <h2 className="text-xl font-semibold text-ink">{tabLabel}</h2>
        <p className="mt-0.5 text-xs leading-relaxed text-gray-600">{REPORT_DESC[tab]}</p>
        <p className="mt-1 text-[11px] text-gray-500">{n} respuestas analizadas{filterText ? ` · Filtros: ${filterText}` : " · Sin filtros"}{compareId && previous.find((p) => p.id === compareId) ? ` · Comparado con: ${previous.find((p) => p.id === compareId)!.name}` : ""}</p>
      </div>
      <FilterBar onExport={enough && downloads ? onExport : undefined} dimensions={facets} valueOf={valueOf} records={records} filters={filters} match={match} toggle={toggle}
        clear={(k) => setFilters((f) => (k ? { ...f, [k]: [] } : {}))} n={n} total={records.length}
        previous={previous} compareId={compareId} setCompareId={setCompareId} />

      <div ref={tabsRef} className="flex scroll-mt-28 items-center gap-2 print:hidden">
      <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-xl bg-gray-100 p-1" role="tablist">
        {TABS.filter((t) => t.id !== "guia1" || ev.includeGuideI || records.some((r) => Object.keys(r.p).length)).map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${tab === t.id ? "bg-surface text-ink shadow-sm" : "text-gray-500 hover:text-gray-800"}`}>
            {t.label}
          </button>
        ))}
      </nav>
      <Help id={`tab.${tab}` as HelpId} />
      </div>

      {records.length === 0 ? (
        <Empty>Aún no hay respuestas en esta evaluación.</Empty>
      ) : !enough ? (
        <Empty>La selección tiene {n} {n === 1 ? "respuesta" : "respuestas"}. Para proteger la confidencialidad se requieren al menos {minGroup}. Quita algún filtro.</Empty>
      ) : (
        <>
          {tab === "resumen" && <Resumen {...{ ev, g, agg, n, prev, fRecs, fScores, maxDomain, maxCat, itemMap, setTab: go, goDomain, setLevels, levelFilter: filters[NIVEL] ?? [], filtered, records, areaHeadcount, minGroup, setOnly, population, onOpen: setSheet, trend }} />}
          {tab === "kpis" && <Kpis kpis={computeKpis({ guide: ev.guide, records: fRecs, minGroup, headcount: ev.headcount, intervention, areaHeadcount, population,
            prevRecords: previous.find((p) => p.id === compareId)?.records.filter((r) => match(r)) })} filtered={filtered} hasPrev={!!compareId}
            history={(() => {
              // Serie histórica de los KPIs de encuesta: periodos anteriores (del más antiguo al más reciente) + actual, con los mismos filtros
              const periods = [...previous].reverse().map((p) => ({ label: p.name, recs: p.records.filter((r) => match(r)) })).filter((p) => p.recs.length >= minGroup);
              if (!periods.length) return undefined;
              const series = [...periods, { label: ev.name, recs: fRecs }].map((p) => computeKpis({ guide: ev.guide, records: p.recs, minGroup, headcount: ev.headcount }));
              return { labels: [...periods.map((p) => p.label), ev.name], byId: Object.fromEntries(series[series.length - 1].map((k) => [k.id, series.map((ks) => ks.find((x) => x.id === k.id)?.value ?? null)])) };
            })()} />}
          {tab === "analisis" && <Analisis {...{ g, agg, prev, fRecs, fScores, dimensions, minGroup }} />}
          {tab === "dominios" && <Dominios {...{ g, agg, n, prev, maxDomain, maxCat, goDomain }} />}
          {tab === "grupos" && <Grupos {...{ ev, g, dimensions, fRecs, fScores, minGroup, setOnly, maxDomain, goDomain }} />}
          {tab === "reactivos" && <Reactivos {...{ g, fRecs, itemMap, onOpen: setSheet, dom, setDom }} />}
          {tab === "guia1" && <GuiaI {...{ ev, fRecs, dimensions, minGroup, canSeeConfidential, ats: intervention.ats }} />}
          {tab === "perfil" && <><Participation records={records} scores={scores} guide={ev.guide} areaHeadcount={areaHeadcount} minGroup={minGroup} onPick={(a) => { setOnly("departamento", a); go("resumen"); }} />
            <Panel title="Pirámide de edad por sexo" subtitle="Cuántos trabajadores hay en cada grupo de edad y cuántos están en riesgo alto"><AgePyramid recs={fRecs} scores={fScores} onPick={toggle} /></Panel>
            <Perfil {...{ dimensions, fRecs, filters, toggle }} /></>}
          {tab === "politicas" && <Policies recs={recommendPolicies({ guide: ev.guide, records: fRecs, scores: fScores, headcount: population ?? ev.headcount, kpis: computeKpis(kpiArgs()),
            prevDomains: prev?.domains, atsRequired: fRecs.filter((r) => r.g1 === 2).length, complaints: intervention.complaints.length, minGroup })}
            evaluationId={ev.id} evaluationName={ev.name} canEdit={canSeeConfidential} />}
          {tab === "metas" && <Goals ev={ev} records={records} scores={scores} fScores={fScores} previous={previous} intervention={intervention} areaHeadcount={areaHeadcount}
            minGroup={minGroup} goals={goals} canEdit={canSeeConfidential} filtered={filtered} />}
          {tab === "plan" && <Plan {...{ ev, g, agg, n, fRecs, maxDomain }} />}
          {sheet && sheet <= g.items && (() => {
            const ranked = topItems(g, fRecs, itemMap);
            const pe = previous.find((p) => p.id === compareId);
            return <ItemSheet guide={ev.guide} evaluationId={ev.id} item={sheet} recs={fRecs} scores={fScores} dimensions={dimensions} minGroup={minGroup}
              canSeeIndividual={canSeeConfidential} population={population}
              prevRecs={pe?.records.filter((r) => match(r))} prevName={pe?.name}
              rank={{ pos: ranked.findIndex((r) => r.n === sheet) + 1 || ranked.length, of: ranked.length }}
              context={{ title: `${ev.company} · ${ev.workplace} · ${ev.name}`,
                filters: filterText }}
              onClose={() => setSheet(null)} onFilter={(k, v) => { setOnly(k, v); setSheet(null); }} />;
          })()}
        </>
      )}
    </div>
  );
}

/* ================= Barra de filtros ================= */
function FilterBar({ dimensions, valueOf, records, filters, match, toggle, clear, n, total, previous, compareId, setCompareId, onExport }: {
  onExport?: () => void; valueOf: (r: Rec, k: string) => string;
  dimensions: { key: string; label: string }[]; records: Rec[]; filters: Filters; match: (r: Rec, skip?: string) => boolean;
  toggle: (k: string, v: string) => void; clear: (k?: string) => void; n: number; total: number;
  previous: PrevRaw[]; compareId: string; setCompareId: (s: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const chips = Object.entries(filters).flatMap(([k, vs]) => vs.map((v) => ({ k, v })));
  const usable = dimensions.filter(({ key }) => new Set(records.map((r) => valueOf(r, key))).size > 1);
  return (
    <div ref={ref} className="card z-20 space-y-2 p-3 md:sticky md:top-0 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <span className="hidden items-center gap-1 text-xs font-semibold uppercase tracking-wide text-gray-500 md:inline-flex">Filtros <Help id="tab.filtros" /></span>
        <button type="button" onClick={() => setMobile((m) => !m)} aria-expanded={mobile}
          className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 px-3 py-1 text-sm text-gray-700 md:hidden">
          Filtros{chips.length > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] text-white">{chips.length}</span>} <span aria-hidden className="text-gray-400">{mobile ? "▴" : "▾"}</span>
        </button>
        <div className={`${mobile ? "flex" : "hidden"} w-full flex-wrap gap-2 md:contents`}>
        {usable.map(({ key, label }) => {
          // Conteos facetados: respetan los demás filtros
          const counts: Record<string, number> = {};
          for (const r of records) if (match(r, key)) { const v = valueOf(r, key); counts[v] = (counts[v] ?? 0) + 1; }
          const all = sortVals(key, [...new Set(records.map((r) => valueOf(r, key)))]);
          const sel = filters[key] ?? [];
          return (
            <div key={key} className="relative">
              <button type="button" onClick={() => setOpen(open === key ? null : key)}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm ${sel.length ? "border-brand-600 bg-brand-50 text-brand-700" : "border-gray-300 bg-surface text-gray-700 hover:border-gray-400"}`}>
                {label}{sel.length > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] text-white">{sel.length}</span>}
                <span aria-hidden className="text-gray-400">▾</span>
              </button>
              {open === key && (
                <div className="absolute left-0 z-30 mt-1 max-h-80 w-72 overflow-auto rounded-lg border border-gray-200 bg-surface p-2 shadow-lg">
                  {all.map((v) => (
                    <label key={v} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-50">
                      <input type="checkbox" checked={sel.includes(v)} onChange={() => toggle(key, v)} />
                      <span className="flex-1 truncate">{showVal(key, v)}</span>
                      <span className="tabular-nums text-xs text-gray-400">{counts[v] ?? 0}</span>
                    </label>
                  ))}
                  {sel.length > 0 && <button className="mt-1 w-full rounded px-2 py-1 text-left text-xs text-brand-700 hover:bg-brand-50" onClick={() => clear(key)}>Quitar este filtro</button>}
                </div>
              )}
            </div>
          );
        })}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-sm">
          {previous.length > 0 && (
            <label className="flex items-center gap-2 text-gray-600">Comparar con
              <select className="rounded-lg border border-gray-300 px-2 py-1 text-sm" value={compareId} onChange={(e) => setCompareId(e.target.value)}>
                <option value="">— ninguno —</option>
                {previous.map((p) => <option key={p.id} value={p.id}>{p.name} (n={p.records.length})</option>)}
              </select>
            </label>
          )}
          <span className="text-gray-600"><b className="tabular-nums text-gray-900">{n}</b> de {total} respuestas</span>
          {onExport && <button type="button" onClick={onExport} className="no-print rounded-lg border border-gray-300 px-2.5 py-1 text-sm font-medium text-gray-700 hover:bg-gray-50" title="Descarga resumen, grupos, reactivos y KPIs con los filtros actuales">Exportar a Excel</button>}
        </div>
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map(({ k, v }) => (
            <button key={k + v} onClick={() => toggle(k, v)} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700 hover:bg-gray-200">
              <span className="text-gray-500">{dimensions.find((d) => d.key === k)?.label}:</span> {showVal(k, v)} <span aria-hidden>×</span>
            </button>
          ))}
          <button onClick={() => clear()} className="text-xs font-medium text-brand-700 hover:underline">Quitar todos</button>
        </div>
      )}
    </div>
  );
}

/* ================= Utilidades UI ================= */
function Empty({ children }: { children: React.ReactNode }) {
  return <div className="card p-10 text-center text-gray-600">{children}</div>;
}
function Panel({ title, subtitle, right, children, className = "" }: { title: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="flex items-center gap-1.5 text-base font-semibold text-gray-900">{title}{(() => { const h = panelHelp(title); return h ? <Help id={h} /> : null; })()}</h2>{subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  );
}
function Badge({ level }: { level: Level }) {
  return <span className="inline-flex h-fit shrink-0 self-start whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: LEVEL_HEX[level], color: LEVEL_TEXT[level] }}>{LEVEL_LABEL[level]}</span>;
}
function Delta({ now, before }: { now: number; before?: number }) {
  if (before === undefined) return null;
  const d = now - before;
  const up = d > 0.05, down = d < -0.05;
  return <span className={`whitespace-nowrap text-xs font-medium tabular-nums ${up ? "text-red-600" : down ? "text-green-700" : "text-gray-500"}`} title="Contra el periodo de comparación (más puntos = más riesgo)">{up ? "▲" : down ? "▼" : "="} {fmt1(Math.abs(d))}</span>;
}
/** Con onClick o href, la tarjeta lleva a lo que resume (pestaña, filtro o página); `go` es el texto de la acción. */
function Kpi({ label, value, sub, tone, onClick, href, go }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string; onClick?: () => void; href?: string; go?: string }) {
  const body = <>
    <div className="flex items-start justify-between gap-1 text-xs font-medium text-gray-500">{label}{`k.${label}` in HELP && <Help id={`k.${label}` as HelpId} />}</div>
    <div className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? "text-gray-900"}`}>{value}</div>
    {sub && <div className="mt-0.5 text-xs text-gray-500">{sub}</div>}
    {(onClick || href) && go && <div className="no-print mt-1.5 text-xs font-medium text-brand-700 group-hover:underline">{go} →</div>}
  </>;
  if (!onClick && !href) return <div className="card p-4">{body}</div>;
  // div con role=link (no <button>) porque la etiqueta puede llevar dentro el botón de ayuda
  const open = () => (href ? window.location.assign(href) : onClick?.());
  return (
    <div role="link" tabIndex={0} onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) open(); }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}
      className="card group cursor-pointer p-4 transition hover:border-brand-600 hover:shadow-md">{body}</div>
  );
}
/** Texto que lleva a su detalle (dentro de párrafos y listas). */
function Go({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="inline text-left font-medium text-brand-700 underline decoration-brand-600/30 underline-offset-2 hover:decoration-brand-600">{children}</button>;
}

type AggT = ReturnType<typeof aggregate>;
type GuideT = (typeof GUIDES)[GuideId];

/* ================= Resumen ================= */
const ALTO_PLUS: Level[] = ["ALTO", "MUY_ALTO"];
const NEEDS_PROGRAM: Level[] = ["MEDIO", "ALTO", "MUY_ALTO"];
const joinEs = (xs: React.ReactNode[]) => xs.map((x, i) => <Fragment key={i}>{i > 0 && (i === xs.length - 1 ? " y " : ", ")}{x}</Fragment>);

function Resumen({ ev, g, agg, n, prev, fRecs, fScores, maxDomain, itemMap, setTab, goDomain, setLevels, levelFilter, filtered, records, areaHeadcount, minGroup, setOnly, population, onOpen, trend }: {
  trend: { name: string; recs: Rec[] }[];
  goDomain: (name: string) => void; setLevels: (ls: Level[]) => void; levelFilter: string[];
  ev: Props["evaluation"]; g: GuideT; agg: AggT; n: number; prev?: Prev; fRecs: Rec[]; fScores: ScoreResult[];
  maxDomain: Record<string, number>; maxCat: Record<string, number>; itemMap: Record<number, { domain: string; category: string }>;
  setTab: (t: TabId) => void; filtered: boolean; records: Rec[]; areaHeadcount: Record<string, number>; minGroup: number; onOpen: (n: number) => void;
  setOnly: (k: string, v: string) => void; population: number | null;
}) {
  const hi = agg.final.distribution.ALTO + agg.final.distribution.MUY_ALTO;
  const sample = ev.guide === "GUIA_III" ? sampleSize(ev.headcount) : ev.headcount;
  const domRank = [...agg.domains].map((d) => ({ ...d, idx: riskIndex(d.mean, g.domainCuts[d.name], maxDomain[d.name]), hi: pct(d.distribution.ALTO + d.distribution.MUY_ALTO, n) })).sort((a, b) => b.idx - a.idx);
  const catRank = [...agg.categories].sort((a, b) => riskIndex(b.mean, g.categoryCuts[b.name], 999) - riskIndex(a.mean, g.categoryCuts[a.name], 999));
  const items = topItems(g, fRecs, itemMap).slice(0, 8);
  const ats = fRecs.filter((r) => r.g1 === 2).length;
  const finals = fScores.map((s) => s.final);
  const change = prev ? meanChange(finals, prev.finals) : null;
  const lvl = agg.final.level;
  const program = NEEDS_PROGRAM.includes(lvl);
  const domHi = domRank.filter((d) => ALTO_PLUS.includes(d.level));
  const priorities = domRank.filter((d) => NEEDS_PROGRAM.includes(d.level)).slice(0, 3);
  const watch = domRank.filter((d) => !NEEDS_PROGRAM.includes(d.level) && d.hi >= 25);

  // Hallazgos automáticos: lo que mencionan (nivel, dominio, reactivo, Guía I) lleva a su detalle
  const insights: React.ReactNode[] = [];
  insights.push(hi
    ? <><Go onClick={() => setLevels(ALTO_PLUS)}>{pct(hi, n)}% de los trabajadores ({hi} de {n}) está en nivel alto o muy alto</Go>{agg.final.distribution.MUY_ALTO ? `; ${agg.final.distribution.MUY_ALTO} de ellos en muy alto` : ""}.</>
    : <>Ningún trabajador está en nivel alto o muy alto.</>);
  if (domHi.length) insights.push(<>{domHi.length} de {domRank.length} dominios están en nivel alto o muy alto; el más crítico es <Go onClick={() => goDomain(domRank[0].name)}>{domRank[0].name}</Go> ({LEVEL_LABEL[domRank[0].level].toLowerCase()}, {domRank[0].hi}% de trabajadores en alto+).</>);
  else insights.push(<>Ningún dominio alcanza nivel alto; el de mayor riesgo es <Go onClick={() => goDomain(domRank[0].name)}>{domRank[0].name}</Go> ({LEVEL_LABEL[domRank[0].level].toLowerCase()}).</>);
  insights.push(<>La categoría más crítica es <Go onClick={() => goDomain(catRank[0].name)}>{catRank[0].name}</Go> ({LEVEL_LABEL[catRank[0].level].toLowerCase()}, {fmt1(catRank[0].mean)} pts).</>);
  if (items[0]) insights.push(<>El reactivo con más riesgo es el <Go onClick={() => onOpen(items[0].n)}>{items[0].n}: “{items[0].text}”</Go> ({items[0].unfav}% de respuestas desfavorables).</>);
  if (watch.length) insights.push(<>En observación: {joinEs(watch.slice(0, 3).map((d) => <Go key={d.name} onClick={() => goDomain(d.name)}>{d.name}</Go>))} {watch.length === 1 ? "tiene" : "tienen"} promedio bajo, pero 25% o más de trabajadores en nivel alto.</>);
  if (ev.includeGuideI && ats) insights.push(<><Go onClick={() => setTab("guia1")}>{ats} {ats === 1 ? "trabajador requiere" : "trabajadores requieren"} valoración clínica</Go> por acontecimientos traumáticos severos (Guía I).</>);

  return (
    <div className="space-y-4 print:space-y-3">
      {/* Veredicto: el resultado en una frase, qué exige la norma y el medidor */}
      <section className="card print-keep overflow-hidden" style={{ borderLeft: `8px solid ${LEVEL_HEX[lvl]}` }}>
        <div className="grid gap-5 p-5 md:grid-cols-[auto_1fr] lg:grid-cols-[auto_1fr_auto] print:grid-cols-[auto_1fr_auto] print:gap-4 print:p-3">
          <div className="flex min-w-40 flex-col justify-center">
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Calificación final</div>
            <div className="mt-0.5 flex items-baseline gap-1.5"><span className="text-5xl font-bold tabular-nums text-ink print:text-4xl">{fmt1(agg.final.mean)}</span><span className="text-sm text-gray-500">pts</span></div>
            <div className="mt-1 flex items-center gap-2"><Badge level={lvl} /><Delta now={agg.final.mean} before={prev?.final} /></div>
            <div className="mt-1 text-xs text-gray-500">{n} respuestas{prev ? ` · vs “${prev.name}”` : ""}</div>
          </div>
          <div className="min-w-0 space-y-3 print:space-y-2">
            <p className="text-lg leading-snug text-ink print:text-base">
              El riesgo psicosocial {filtered ? "de la selección" : "del centro de trabajo"} es <b>{LEVEL_LABEL[lvl].toLowerCase()}</b>
              {hi ? <>: <b>{pct(hi, n)}%</b> de los trabajadores está en nivel alto o muy alto</> : ": ningún trabajador está en nivel alto o muy alto"}.
              {priorities.length > 0 && <> Lo que más pesa: {joinEs(priorities.map((d) => <b key={d.name}>{d.name}</b>))}.</>}
              {prev && change && <> Contra “{prev.name}” la calificación {Math.abs(change.delta) < 0.05 ? "se mantiene" : change.delta > 0 ? `sube ${fmt1(change.delta)} puntos` : `baja ${fmt1(-change.delta)} puntos`}{Math.abs(change.delta) >= 0.05 && (change.significant ? " y el cambio es real" : ", dentro del margen de error")}.</>}
            </p>
            <div className={`rounded-lg p-3 text-sm print:p-2 ${program ? "bg-red-50 text-red-900" : "bg-surface-2 text-gray-700"}`}>
              <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">Qué exige la NOM-035</div>
              <p className="mt-0.5">
                {program
                  ? "Elaborar y aplicar un Programa de intervención (numeral 8.4): áreas y trabajadores sujetos, acciones, fechas, responsables, control de avances y evaluación posterior; además, revisar y difundir la política de prevención."
                  : LEVEL_ACTION[lvl]}
                {ev.includeGuideI && ats > 0 && <> Canalizar a valoración clínica a {ats} {ats === 1 ? "trabajador identificado" : "trabajadores identificados"} con la Guía I.</>}
              </p>
            </div>
            <FinalPrecision finals={finals} headcount={population ?? 0} />
          </div>
          <div className="hidden w-56 flex-col items-center justify-center lg:flex print:flex print:w-44">
            <Gauge value={agg.final.mean} cuts={g.finalCuts} max={g.items * 4 * 0.5} prev={prev?.final} />
            <div className="text-[11px] text-gray-500">{prev ? `Línea punteada: ${prev.name}` : "Rangos de la norma"}</div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Kpi label="Respuestas analizadas" value={n} sub={filtered ? `de ${records.length} en total` : ev.headcount ? `${pct(records.length, ev.headcount)}% de ${ev.headcount} trabajadores` : undefined}
          onClick={() => setTab("perfil")} go="Ver participantes" />
        <Kpi label={ev.guide === "GUIA_III" ? "Avance contra la muestra" : "Avance contra plantilla"} value={`${sample ? Math.min(999, pct(records.length, sample)) : 0}%`}
          sub={`${records.length} de ${sample} requeridas`} tone={records.length >= sample ? "text-green-700" : "text-amber-600"} onClick={() => setTab("perfil")} go="Ver participación por área" />
        <Kpi label="Nivel alto o muy alto" value={`${pct(hi, n)}%`} sub={`${hi} trabajadores`} tone={pct(hi, n) >= 50 ? "text-red-600" : "text-gray-900"}
          onClick={hi ? () => setLevels(ALTO_PLUS) : undefined} go="Filtrar a estos trabajadores" />
        <Kpi label="Dominios en nivel alto" value={<>{domHi.length}<span className="text-base font-medium text-gray-400"> de {domRank.length}</span></>}
          sub={domHi.length ? `${domHi.filter((d) => d.level === "MUY_ALTO").length} en muy alto` : "ninguno en alto o muy alto"}
          tone={domHi.length ? "text-red-600" : "text-gray-900"} onClick={() => setTab("dominios")} go="Ver semáforo" />
        {ev.includeGuideI
          ? <Kpi label="Guía I: requieren valoración" value={ats} sub={`${pct(ats, n)}% de la selección`} tone={ats ? "text-red-600" : "text-gray-900"} onClick={() => setTab("guia1")} go="Ver Guía I" />
          : <Kpi label="Categoría más crítica" value={<span className="text-base">{catRank[0].name}</span>} sub={<Badge level={catRank[0].level} />} onClick={() => goDomain(catRank[0].name)} go="Ver sus reactivos" />}
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_3fr] print:grid-cols-[2fr_3fr] print:gap-3">
        <Panel title="Trabajadores por nivel de riesgo" subtitle="Calificación final individual · clic en un nivel para filtrar el tablero">
          <LevelDonut dist={agg.final.distribution} total={n} label="Distribución por nivel" active={levelFilter}
            onPick={(l) => setLevels(levelFilter.length === 1 && levelFilter[0] === l ? [] : [l])} />
        </Panel>
        <Panel title="Hallazgos principales" subtitle={`Generados a partir de los datos ${filtered ? "filtrados" : "de la evaluación"}`}>
          <ol className="space-y-2 text-sm text-gray-700 print:space-y-1.5">
            {insights.map((t, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-50 text-[11px] font-bold text-brand-700">{i + 1}</span>
                <span className="min-w-0">{t}</span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 print:gap-3">
        <Panel title="Categorías" subtitle="Barra: calificación promedio · fondo: rangos de la norma" right={<button className="no-print text-xs text-brand-700 hover:underline" onClick={() => setTab("dominios")}>Detalle →</button>}>
          <div className="space-y-3 print:space-y-2">
            {agg.categories.map((c) => (
              <div key={c.name}>
                <div className="mb-0.5 flex items-center justify-between gap-2 text-sm">
                  <Go onClick={() => goDomain(c.name)}>{c.name}</Go>
                  <span className="flex items-center gap-2"><Delta now={c.mean} before={prev?.categories[c.name]} /><b className="tabular-nums">{fmt1(c.mean)}</b><Badge level={c.level} /></span>
                </div>
                <BulletBar value={c.mean} cuts={g.categoryCuts[c.name]} max={0} prev={prev?.categories[c.name]} label={c.name} />
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Dominios ordenados por riesgo" subtitle={`Índice 0–5: cada tramo es un nivel de la norma${prev ? " · marca: periodo anterior" : ""}`}>
          <DomainRank rows={domRank} goDomain={goDomain} prevMean={prev?.domains}
            prev={prev ? Object.fromEntries(domRank.map((d) => [d.name, riskIndex(prev.domains[d.name] ?? 0, g.domainCuts[d.name], maxDomain[d.name])])) : undefined} />
        </Panel>
      </div>

      <Panel title="Prioridades de intervención" className="print-keep"
        subtitle={priorities.length ? "Dominios en nivel medio o superior con mayor riesgo y las primeras acciones sugeridas" : "Ningún dominio está en nivel medio o superior"}
        right={<button className="no-print text-xs font-medium text-brand-700 hover:underline" onClick={() => setTab("plan")}>Plan de acción completo →</button>}>
        {priorities.length ? (
          <div className="grid gap-3 md:grid-cols-3 print:grid-cols-3">
            {priorities.map((d, i) => (
              <div key={d.name} className="rounded-lg border border-line p-3" style={{ borderTop: `4px solid ${LEVEL_HEX[d.level]}` }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-gray-500">Prioridad {i + 1}</div>
                    <button type="button" onClick={() => goDomain(d.name)} className="text-left text-sm font-semibold text-ink hover:underline">{d.name}</button>
                  </div>
                  <Badge level={d.level} />
                </div>
                <div className="mt-0.5 text-[11px] tabular-nums text-gray-500">{fmt1(d.mean)} pts · {d.hi}% de trabajadores en alto+</div>
                <ul className="mt-2 space-y-1 text-xs text-gray-700">
                  {INTERVENTIONS[d.name].actions.slice(0, 2).map((a) => <li key={a} className="flex gap-1.5"><span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: LEVEL_HEX[d.level] }} /><span>{a}</span></li>)}
                </ul>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-gray-600">{LEVEL_ACTION[lvl]}</p>}
      </Panel>

      {trend.filter((t) => t.recs.length >= minGroup).length >= 2 && (
        <Panel title="Evolución entre evaluaciones" subtitle="Mismo centro y mismos filtros en cada periodo; pase el cursor para ver el detalle" className="print-keep">
          <Trend guide={ev.guide} periods={trend} headcount={population ?? ev.headcount} />
        </Panel>
      )}

      <Priority fRecs={fRecs} fScores={fScores} areaHeadcount={areaHeadcount} headcount={ev.headcount} total={records.length} minGroup={minGroup} onPick={(a) => setOnly("departamento", a)} />

      <Panel title="Reactivos con mayor riesgo" subtitle="Ordenados por puntos promedio · barra: respuestas según su riesgo" right={<RiskLegend />}>
        <ItemRows rows={items} onOpen={onOpen} />
        <button className="no-print mt-3 text-sm font-medium text-brand-700 hover:underline" onClick={() => setTab("reactivos")}>Ver los {g.items} reactivos →</button>
      </Panel>
    </div>
  );
}

/** Dominios ordenados por índice de riesgo 0–5: barra del color de su nivel sobre los cinco tramos de la norma. */
function DomainRank({ rows, prev, prevMean, goDomain }: {
  rows: { name: string; mean: number; level: Level; idx: number; hi: number }[];
  prev?: Record<string, number>; prevMean?: Record<string, number>; goDomain: (name: string) => void;
}) {
  const { show, hide } = useTip();
  return (
    <div className="space-y-1.5 print:space-y-1">
      {rows.map((d) => (
        <div key={d.name} className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm"
          onMouseMove={(e) => show(e, <><b>{d.name}</b><br />{fmt1(d.mean)} pts · {LEVEL_LABEL[d.level]}<br />{d.hi}% de trabajadores en alto o muy alto</>)} onMouseLeave={hide}>
          <button type="button" onClick={() => goDomain(d.name)} className="truncate text-left text-brand-700 hover:underline">{d.name}</button>
          <span className="relative block h-3.5">
            <span className="absolute inset-0 flex gap-[2px] overflow-hidden rounded">{LEVELS.map((l) => <span key={l} className="flex-1" style={{ background: LEVEL_HEX[l], opacity: 0.18 }} />)}</span>
            <span className="absolute inset-y-[3px] left-0 rounded-r" style={{ width: `${(d.idx / 5) * 100}%`, background: LEVEL_HEX[d.level] }} />
            {prev && <span className="absolute -inset-y-0.5 w-0.5 bg-gray-900/70" style={{ left: `${(prev[d.name] / 5) * 100}%` }} />}
          </span>
          <span className="flex w-32 items-center justify-end gap-1.5"><Delta now={d.mean} before={prevMean?.[d.name]} /><b className="tabular-nums">{fmt1(d.mean)}</b><Badge level={d.level} /></span>
        </div>
      ))}
    </div>
  );
}

/* ================= Categorías y dominios ================= */
function Dominios({ g, agg, n, prev, maxDomain, goDomain }: { g: GuideT; agg: AggT; n: number; prev?: Prev; maxDomain: Record<string, number>; maxCat: Record<string, number>; goDomain: (name: string) => void }) {
  return (
    <div className="space-y-4 print:space-y-3">
    <Panel title="Semáforo por categoría y dominio" subtitle="Calificación promedio, rangos de la norma y distribución de trabajadores por nivel · clic en un nombre para ver sus reactivos">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead className="border-b border-gray-200"><tr>
            <th className="th">Categoría / dominio</th><th className="th text-right">Calif.</th>{prev && <th className="th text-right">Δ</th>}<th className="th">Nivel</th>
            <th className="th w-[28%]">Posición en los rangos</th><th className="th w-[24%]">Trabajadores por nivel</th><th className="th text-right">Alto+</th>
          </tr></thead>
          <tbody>
            {agg.categories.map((c) => (
              <Fragment key={c.name}>
                <tr className="border-t border-gray-200 bg-gray-50">
                  <td className="td font-semibold"><Go onClick={() => goDomain(c.name)}>{c.name}</Go></td>
                  <td className="td text-right font-semibold tabular-nums">{fmt1(c.mean)}</td>
                  {prev && <td className="td text-right"><Delta now={c.mean} before={prev.categories[c.name]} /></td>}
                  <td className="td"><Badge level={c.level} /></td>
                  <td className="td"><BulletBar value={c.mean} cuts={g.categoryCuts[c.name]} max={0} prev={prev?.categories[c.name]} label={c.name} /></td>
                  <td className="td"><LevelStack dist={c.distribution} total={n} /></td>
                  <td className="td text-right tabular-nums">{pct(c.distribution.ALTO + c.distribution.MUY_ALTO, n)}%</td>
                </tr>
                {agg.domains.filter((d) => d.category === c.name).map((d) => (
                  <tr key={d.name} className="border-t border-gray-100">
                    <td className="td pl-7 text-gray-700"><Go onClick={() => goDomain(d.name)}>{d.name}</Go><div className="text-[11px] text-gray-400">Reactivos {g.domains[d.name].slice().sort((a, b) => a - b).join(", ")}</div></td>
                    <td className="td text-right tabular-nums">{fmt1(d.mean)}</td>
                    {prev && <td className="td text-right"><Delta now={d.mean} before={prev.domains[d.name]} /></td>}
                    <td className="td"><Badge level={d.level} /></td>
                    <td className="td"><BulletBar value={d.mean} cuts={g.domainCuts[d.name]} max={maxDomain[d.name]} prev={prev?.domains[d.name]} label={d.name} /></td>
                    <td className="td"><LevelStack dist={d.distribution} total={n} /></td>
                    <td className="td text-right tabular-nums">{pct(d.distribution.ALTO + d.distribution.MUY_ALTO, n)}%</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">{LEVELS.map((l) => <Badge key={l} level={l} />)}</div>
    </Panel>
    <Panel title="Perfil de riesgo por dominio" subtitle={`Índice 0–5 (cada anillo es un nivel)${prev ? " · punteado: periodo anterior" : ""} · clic en un dominio para ver sus reactivos`} className="print-keep">
      <div className="mx-auto max-w-2xl print:max-w-md">
        <Radar axes={agg.domains.map((d) => ({ label: d.name, value: riskIndex(d.mean, g.domainCuts[d.name], maxDomain[d.name]), raw: `${fmt1(d.mean)} pts`, level: d.level }))}
          compare={prev ? agg.domains.map((d) => riskIndex(prev.domains[d.name] ?? 0, g.domainCuts[d.name], maxDomain[d.name])) : undefined} onPick={goDomain} />
      </div>
    </Panel>
    </div>
  );
}

/* ================= Comparativo por grupos ================= */
function Grupos({ ev, g, dimensions, fRecs, fScores, minGroup, setOnly, maxDomain, goDomain }: {
  ev: Props["evaluation"]; g: GuideT; dimensions: { key: string; label: string }[]; fRecs: Rec[]; fScores: ScoreResult[];
  minGroup: number; setOnly: (k: string, v: string) => void; maxDomain: Record<string, number>; goDomain: (name: string) => void;
}) {
  const usable = dimensions.filter(({ key }) => new Set(fRecs.map((r) => r.d[key])).size > 1);
  const [dim, setDim] = useState(usable[0]?.key ?? "departamento");
  const [level, setLevel] = useState<"categorias" | "dominios">("categorias");
  const [sort, setSort] = useState<"riesgo" | "nombre" | "n">("riesgo");

  if (!usable.length) return <Empty>Todos los trabajadores seleccionados comparten los mismos datos generales; no hay grupos que comparar.</Empty>;
  const d = usable.some((u) => u.key === dim) ? dim : usable[0].key;
  const groups: Record<string, ScoreResult[]> = {};
  fRecs.forEach((r, i) => (groups[r.d[d]] ??= []).push(fScores[i]));
  let rows = Object.entries(groups).map(([name, sc]) => ({ name, n: sc.length, hidden: sc.length < minGroup, agg: aggregate(ev.guide, sc) }));
  rows = sort === "nombre" ? rows.sort((a, b) => a.name.localeCompare(b.name, "es")) : sort === "n" ? rows.sort((a, b) => b.n - a.n)
    : rows.sort((a, b) => (a.hidden ? 1 : 0) - (b.hidden ? 1 : 0) || b.agg.final.mean - a.agg.final.mean);
  const cols = level === "categorias" ? Object.keys(g.categories) : Object.keys(g.domains);
  const label = dimensions.find((x) => x.key === d)?.label ?? d;

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="text-sm"><span className="label">Agrupar por</span>
          <select className="input w-56" value={d} onChange={(e) => setDim(e.target.value)}>{usable.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</select></label>
        <label className="text-sm"><span className="label">Mostrar</span>
          <select className="input w-44" value={level} onChange={(e) => setLevel(e.target.value as typeof level)}><option value="categorias">Categorías</option><option value="dominios">Dominios</option></select></label>
        <label className="text-sm"><span className="label">Ordenar</span>
          <select className="input w-44" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="riesgo">Mayor riesgo primero</option><option value="nombre">Alfabético</option><option value="n">Más respuestas</option></select></label>
        <p className="text-xs text-gray-500 md:ml-auto print:hidden">Grupos con menos de {minGroup} respuestas se ocultan en pantalla (sí aparecen en el PDF). Clic en un grupo para filtrar todo el tablero.</p>
      </div>

      <Panel title={`Calificación final por ${label.toLowerCase()}`} subtitle="Punto: promedio del grupo · línea: margen de error al 95% · barra derecha: composición por nivel. Clic en un grupo para filtrar">
        <GroupForest guide={ev.guide} label={label} onPick={(v) => setOnly(d, v)} overall={fScores.reduce((t, x) => t + x.final, 0) / (fScores.length || 1)}
          rows={rows.map((r) => ({ name: r.name, n: r.n, hidden: r.hidden, scores: groups[r.name] }))} />
      </Panel>

      <Panel title={`Mapa de calor: ${level === "categorias" ? "categorías" : "dominios"} por ${label.toLowerCase()}`} subtitle="Calificación promedio coloreada por nivel de riesgo">
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0">
            <thead><tr>
              <th className="th sticky left-0 bg-surface">{label}</th><th className="th text-right">n</th><th className="th text-center">Final</th>
              {cols.map((c) => <th key={c} className="th min-w-[86px] text-center align-bottom normal-case tracking-normal"><button type="button" onClick={() => goDomain(c)} title="Ver sus reactivos" className="line-clamp-3 text-brand-700 hover:underline">{c}</button></th>)}
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td className="td sticky left-0 bg-surface"><button className="text-left font-medium text-brand-700 hover:underline disabled:text-gray-500 disabled:no-underline" disabled={r.hidden} onClick={() => setOnly(d, r.name)}>{r.name}{r.hidden && <span className="hidden print:inline">*</span>}</button></td>
                  <td className="td text-right tabular-nums text-gray-500">{r.n}</td>
                  <HeatCell hidden={r.hidden} printHidden value={r.agg.final.mean} level={r.agg.final.level} tip={<><b>{r.name}</b> · Final {fmt1(r.agg.final.mean)}</>} />
                  {cols.map((c) => {
                    const x = level === "categorias" ? r.agg.categories.find((k) => k.name === c) : r.agg.domains.find((k) => k.name === c);
                    return <HeatCell key={c} hidden={r.hidden} printHidden value={x?.mean} level={x?.level}
                      tip={x && <><b>{r.name}</b><br />{c}: {fmt1(x.mean)} ({LEVEL_LABEL[x.level]})<br />Alto+: {pct(x.distribution.ALTO + x.distribution.MUY_ALTO, r.n)}% de {r.n}
                        {level === "dominios" && <><br /><span className="text-gray-500">Índice {fmt1(riskIndex(x.mean, g.domainCuts[c], maxDomain[c]))}/5</span></>}</>} />;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {rows.some((r) => r.hidden) && (
        <p className="hidden text-xs text-gray-600 print:block">* Grupo con menos de {minGroup} respuestas. Sus resultados pueden identificar a personas concretas: este documento debe manejarse de forma confidencial y no usarse para evaluar a trabajadores en lo individual.</p>
      )}
    </div>
  );
}

/* ================= Reactivos ================= */
type ItemRow = { n: number; text: string; domain: string; category: string; counts: number[]; answered: number; mean: number; unfav: number; inverse: boolean };
function topItems(g: GuideT, recs: Rec[], itemMap: Record<number, { domain: string; category: string }>): ItemRow[] {
  return Array.from({ length: g.items }, (_, i) => {
    const n = i + 1;
    const counts = [0, 0, 0, 0, 0]; // por puntos de riesgo 0..4
    let answered = 0;
    for (const r of recs) {
      const v = r.it[i];
      if (v === null || v === undefined) continue;
      counts[g.inverse.has(n) ? v : 4 - v]++; answered++;
    }
    const pts = counts.reduce((s, c, k) => s + c * k, 0);
    return { n, text: g.text(n), ...itemMap[n], counts, answered, mean: answered ? pts / answered : 0, unfav: pct(counts[3] + counts[4], answered), inverse: g.inverse.has(n) };
  }).filter((r) => r.answered > 0).sort((a, b) => b.mean - a.mean);
}
function ItemRows({ rows, onOpen }: { rows: ItemRow[]; onOpen?: (n: number) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px]">
        <thead className="border-b border-gray-200"><tr>
          <th className="th w-10">#</th><th className="th">Reactivo</th><th className="th w-[28%]">Respuestas (riesgo ← → )</th><th className="th text-right">Desfav.</th><th className="th text-right">Pts.</th>
        </tr></thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((r) => (
            <tr key={r.n} className={onOpen ? "cursor-pointer hover:bg-gray-50" : ""} onClick={() => onOpen?.(r.n)}
              tabIndex={onOpen ? 0 : undefined} onKeyDown={(e) => { if (onOpen && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onOpen(r.n); } }}>
              <td className="td text-gray-500 tabular-nums">{r.n}</td>
              <td className="td"><div className="text-gray-900">{r.text}{onOpen && <span className="no-print ml-1.5 whitespace-nowrap text-xs font-medium text-brand-700">Ver ficha →</span>}</div><div className="text-[11px] text-gray-400">{r.domain} · {r.answered} respuestas{r.inverse ? " · reactivo positivo (Siempre = 0)" : ""}</div></td>
              <td className="td"><RiskDiverging counts={r.counts} label={`${r.n}. ${r.text}`} /></td>
              <td className="td text-right tabular-nums">{r.unfav}%</td>
              <td className="td text-right font-semibold tabular-nums">{r.mean.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Reactivos({ g, fRecs, itemMap, onOpen, dom, setDom }: { g: GuideT; fRecs: Rec[]; itemMap: Record<number, { domain: string; category: string }>; onOpen: (n: number) => void; dom: string; setDom: (d: string) => void }) {
  const [q, setQ] = useState("");
  const [order, setOrder] = useState<"riesgo" | "numero">("riesgo");
  let rows = topItems(g, fRecs, itemMap);
  if (order === "numero") rows = rows.sort((a, b) => a.n - b.n);
  if (dom) rows = rows.filter((r) => r.domain === dom || r.category === dom);
  const t = q.trim().toLowerCase();
  if (t) rows = rows.filter((r) => r.text.toLowerCase().includes(t) || String(r.n) === t);
  return (
    <Panel title="Análisis por reactivo" subtitle="Las respuestas se ordenan por su riesgo real (en reactivos positivos, “Siempre” es sin riesgo)" right={<RiskLegend />}>
      <div className="mb-3 flex flex-wrap gap-3">
        <input className="input max-w-xs" placeholder="Buscar texto o número…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input max-w-xs" value={dom} onChange={(e) => setDom(e.target.value)}>
          <option value="">Todas las categorías y dominios</option>
          {Object.entries(g.categories).map(([c, ds]) => <optgroup key={c} label={c}><option value={c}>{c} (toda)</option>{ds.map((d2) => <option key={d2} value={d2}>{d2}</option>)}</optgroup>)}
        </select>
        <select className="input max-w-[12rem]" value={order} onChange={(e) => setOrder(e.target.value as typeof order)}><option value="riesgo">Mayor riesgo primero</option><option value="numero">Por número</option></select>
        <span className="self-center text-sm text-gray-500">{rows.length} reactivos</span>
      </div>
      <ItemRows rows={rows} onOpen={onOpen} />
    </Panel>
  );
}

/* ================= Guía I y entorno físico ================= */
function GuiaI({ ev, fRecs, dimensions, minGroup, canSeeConfidential, ats }: { ev: Props["evaluation"]; fRecs: Rec[]; dimensions: { key: string; label: string }[]; minGroup: number; canSeeConfidential: boolean; ats: InterventionData["ats"] }) {
  const n = fRecs.length;
  const ev1 = fRecs.filter((r) => r.g1 >= 1).length, req = fRecs.filter((r) => r.g1 === 2).length;
  const only = ev1 - req, none = n - ev1;
  const [dim, setDim] = useState("departamento");
  const dimLabel = dimensions.find((d) => d.key === dim)?.label ?? "Grupo";
  const groups: Record<string, Rec[]> = {};
  fRecs.forEach((r) => (groups[r.d[dim]] ??= []).push(r));
  const rows = Object.entries(groups).map(([name, rs]) => ({ name, k: rs.length, a: rs.filter((r) => r.g1 === 1).length, b: rs.filter((r) => r.g1 === 2).length }))
    .sort((x, y) => (x.k < minGroup ? 1 : 0) - (y.k < minGroup ? 1 : 0) || y.b / y.k - x.b / x.k || y.k - x.k);
  const factors = [...new Set(fRecs.flatMap((r) => Object.keys(r.p)))];
  const phys = factors.map((f) => {
    const counts = PHYS_ORDER.map((o) => fRecs.filter((r) => r.p[f] === o).length);
    const tot = counts.reduce((a, b) => a + b, 0) || 1;
    return { f, counts, tot, good: pct(counts[0] + counts[1], tot), bad: pct(counts[3] + counts[4], tot) };
  }).sort((a, b) => b.bad - a.bad);
  const worst = phys.filter((p) => p.bad >= 25).slice(0, 3);
  const pending = ats.filter((a) => a.status !== "ATENDIDO").length;
  const G1 = [
    { label: "Sin acontecimiento traumático", n: none, color: "var(--risk-2)" },
    { label: "Acontecimiento sin criterios clínicos", n: only, color: "var(--lv-medio)" },
    { label: "Requieren valoración clínica", n: req, color: "var(--lv-muyalto)" },
  ];
  const { show, hide } = useTip();

  if (!ev.includeGuideI && !factors.length) return <Empty>Esta evaluación no incluye la Guía I ni las preguntas de condiciones físicas del lugar de trabajo.</Empty>;
  return (
    <div className="space-y-4 print:space-y-3">
      {ev.includeGuideI && (
        <>
          {/* Veredicto: cuántos requieren valoración, cómo se reparte la plantilla y qué exige la norma */}
          <section className="card print-keep overflow-hidden" style={{ borderLeft: `8px solid ${req ? "var(--lv-muyalto)" : "var(--lv-bajo)"}` }}>
            <div className="grid gap-5 p-5 md:grid-cols-[auto_1fr] print:grid-cols-[auto_1fr] print:gap-4 print:p-3">
              <div className="flex min-w-40 flex-col justify-center">
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Requieren valoración clínica</div>
                <div className={`mt-0.5 text-5xl font-bold tabular-nums print:text-4xl ${req ? "text-red-600" : "text-ink"}`}>{req}</div>
                <div className="mt-1 text-xs text-gray-500">de {n} trabajadores · {pct(req, n)}%</div>
              </div>
              <div className="min-w-0 space-y-3 print:space-y-2">
                <p className="text-base leading-snug text-ink">
                  {req
                    ? <><b>{req} {req === 1 ? "trabajador vivió" : "trabajadores vivieron"}</b> un acontecimiento traumático severo y {req === 1 ? "presenta" : "presentan"} síntomas (recuerdos persistentes, evitación o afectación) que requieren valoración clínica.</>
                    : <>Ningún trabajador requiere valoración clínica.</>}
                  {only > 0 && <> Otros {only} vivieron un acontecimiento, pero sin criterios clínicos.</>}
                </p>
                <div>
                  <div className="flex h-5 gap-[2px] overflow-hidden rounded">
                    {G1.map((s) => s.n > 0 && <span key={s.label} style={{ width: `${(s.n / (n || 1)) * 100}%`, background: s.color }}
                      onMouseMove={(e) => show(e, <><b>{s.label}</b>: {s.n} ({pct(s.n, n)}%)</>)} onMouseLeave={hide} />)}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                    {G1.map((s) => <span key={s.label} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.label}: <b className="text-ink">{s.n}</b> ({pct(s.n, n)}%)</span>)}
                  </div>
                </div>
                <div className={`rounded-lg p-3 text-sm print:p-2 ${req ? "bg-red-50 text-red-900" : "bg-surface-2 text-gray-700"}`}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">Qué exige la NOM-035 (numerales 5.5 y 5.6)</div>
                  <p className="mt-0.5">{req ? `${GUIA_I_ACTION} El resultado individual es confidencial.` : "Mantener la identificación de trabajadores expuestos a acontecimientos traumáticos severos y canalizar de inmediato a quien lo requiera."}</p>
                </div>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Sin acontecimiento traumático" value={none} sub={`${pct(none, n)}%`} />
            <Kpi label="Vivieron un acontecimiento (sin criterios clínicos)" value={only} sub={`${pct(only, n)}%`} tone="text-amber-600" />
            <Kpi label="Requieren valoración clínica" value={req} sub={`${pct(req, n)}%`} tone={req ? "text-red-600" : "text-gray-900"}
              href={canSeeConfidential && req ? `/admin/evaluaciones/${ev.id}/confidencial` : undefined} go="Ir al seguimiento confidencial" />
            <Kpi label="Casos pendientes de atención" value={pending} sub={`de ${ats.length} en seguimiento · todo el centro`} tone={pending ? "text-amber-600" : "text-gray-900"} />
          </div>

          <Panel title={`Guía I por ${dimLabel.toLowerCase()}`} subtitle={`Trabajadores por resultado; primero los grupos con más casos · grupos con menos de ${minGroup} respuestas se ocultan por confidencialidad`}
            right={<select className="input w-52 print:hidden" value={dim} onChange={(e) => setDim(e.target.value)}>{dimensions.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}</select>}>
            <table className="w-full text-sm">
              <thead className="border-b border-line"><tr>
                <th className="th">{dimLabel}</th><th className="th text-right">n</th><th className="th w-[34%]">Resultado</th>
                <th className="th text-right">Sin acont.</th><th className="th text-right">Sin criterios</th><th className="th text-right">Requieren</th>
              </tr></thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r) => (
                  <tr key={r.name}>
                    <td className="td text-ink">{r.name}</td>
                    <td className="td text-right tabular-nums text-gray-500">{r.k}</td>
                    {r.k < minGroup ? <td className="td text-xs text-gray-400" colSpan={4}>Grupo pequeño: datos ocultos por confidencialidad</td> : <>
                      <td className="td">
                        <span className="flex h-3.5 gap-[2px] overflow-hidden rounded bg-gray-100"
                          onMouseMove={(e) => show(e, <><b>{r.name}</b><br />Sin acontecimiento: {r.k - r.a - r.b}<br />Acontecimiento sin criterios: {r.a}<br />Requieren valoración: {r.b}</>)} onMouseLeave={hide}>
                          {[r.k - r.a - r.b, r.a, r.b].map((v, i) => v > 0 && <span key={i} style={{ width: `${(v / r.k) * 100}%`, background: G1[i].color }} />)}
                        </span>
                      </td>
                      <td className="td text-right tabular-nums">{r.k - r.a - r.b}</td>
                      <td className="td text-right tabular-nums">{r.a}</td>
                      <td className={`td text-right tabular-nums ${r.b ? "font-semibold text-red-700" : ""}`}>{r.b} <span className="text-xs font-normal text-gray-500">({pct(r.b, r.k)}%)</span></td>
                    </>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>

          <Panel title="Seguimiento de casos" subtitle="Embudo de atención de todo el centro (no aplica filtros): dónde se detienen los casos" className="print-keep">
            <AtsFunnel ats={ats} />
          </Panel>
        </>
      )}
      {phys.length > 0 && (
        <Panel title="Condiciones físicas del lugar de trabajo" className="print-keep"
          subtitle="Percepción de los trabajadores, de la peor a la mejor evaluada (complementa la categoría Ambiente de trabajo)">
          {worst.length > 0 && <p className="mb-3 text-sm text-gray-700">Peor evaluadas: {joinEs(worst.map((p) => <b key={p.f}>{p.f} ({p.bad}% mal o muy mal)</b>))}. Conviene verificarlas en el recorrido con la comisión de seguridad e higiene.</p>}
          <table className="w-full text-sm">
            <thead className="border-b border-line"><tr><th className="th">Factor</th><th className="th w-[55%]">Respuestas</th><th className="th text-right">Bien</th><th className="th text-right">Mal</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {phys.map((p) => (
                <tr key={p.f} onMouseMove={(e) => show(e, <><b>{p.f}</b>{PHYS_ORDER.map((o, i) => <div key={o}>{o}: {p.counts[i]} ({pct(p.counts[i], p.tot)}%)</div>)}</>)} onMouseLeave={hide}>
                  <td className="td text-ink">{p.f}</td>
                  <td className="td"><span className="flex h-3.5 gap-[2px] overflow-hidden rounded">{p.counts.map((c, i) => c > 0 && <span key={i} style={{ width: `${(c / p.tot) * 100}%`, background: PHYS_HEX[i] }} />)}</span></td>
                  <td className="td text-right tabular-nums text-gray-600">{p.good}%</td>
                  <td className={`td text-right tabular-nums ${p.bad >= 25 ? "font-semibold text-red-700" : "text-gray-600"}`}>{p.bad}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-600">{PHYS_ORDER.map((o, i) => <span key={o} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: PHYS_HEX[i] }} />{o}</span>)}</div>
        </Panel>
      )}
    </div>
  );
}

/* ================= Perfil ================= */
function Perfil({ dimensions, fRecs, filters, toggle }: { dimensions: { key: string; label: string }[]; fRecs: Rec[]; filters: Filters; toggle: (k: string, v: string) => void }) {
  return (
    <div className="print-cols print-cols-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {dimensions.map(({ key, label }) => {
        const c: Record<string, number> = {};
        fRecs.forEach((r) => (c[r.d[key]] = (c[r.d[key]] ?? 0) + 1));
        const data = sortVals(key, Object.keys(c)).map((k) => [k, c[k]] as [string, number]);
        if (data.length === 1 && data[0][0] === "Sin dato") return null;
        return <Panel key={key} title={label} subtitle="Clic en una barra para filtrar"><FreqBars data={ORDINAL[key] ? data : data.sort((a, b) => b[1] - a[1])} onPick={(v) => toggle(key, v)} active={filters[key]} /></Panel>;
      })}
    </div>
  );
}

/* ================= Plan de acción ================= */
function Plan({ ev, g, agg, n, fRecs, maxDomain }: { ev: Props["evaluation"]; g: GuideT; agg: AggT; n: number; fRecs: Rec[]; maxDomain: Record<string, number> }) {
  const downloads = useCanDownload();
  const doms = agg.domains.map((d) => ({ ...d, idx: riskIndex(d.mean, g.domainCuts[d.name], maxDomain[d.name]), hi: pct(d.distribution.ALTO + d.distribution.MUY_ALTO, n) }))
    .sort((a, b) => b.idx - a.idx);
  const priority = doms.filter((d) => ["MEDIO", "ALTO", "MUY_ALTO"].includes(d.level));
  const watch = doms.filter((d) => !["MEDIO", "ALTO", "MUY_ALTO"].includes(d.level) && d.hi >= 25);
  const req = fRecs.filter((r) => r.g1 === 2).length;

  function exportCsv() {
    const rows = [["Prioridad", "Dominio", "Categoría", "Calificación", "Nivel", "% trabajadores alto o muy alto", "Nivel de intervención", "Acción sugerida", "Responsable", "Fecha compromiso", "Indicador de seguimiento"]];
    priority.forEach((d, i) => INTERVENTIONS[d.name].actions.forEach((a) =>
      rows.push([String(i + 1), d.name, d.category, fmt1(d.mean), LEVEL_LABEL[d.level], `${d.hi}%`, INTERVENTIONS[d.name].level, a, "", "", ""])));
    if (req) rows.push(["—", "Guía I", "Acontecimientos traumáticos severos", String(req), "Requieren valoración", "", "Tercer nivel", GUIA_I_ACTION, "", "", ""]);
    const csv = "﻿" + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `Plan_intervencion_${ev.name.replace(/\s+/g, "_")}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="space-y-4">
      <Panel title="Criterio general para la toma de acciones" subtitle={`Calificación final ${fmt1(agg.final.mean)} · ${LEVEL_LABEL[agg.final.level]}`}
        right={downloads ? <button className="btn-primary print:hidden" onClick={exportCsv}>Exportar plan (Excel/CSV)</button> : undefined}>
        <div className="flex items-start gap-3"><Badge level={agg.final.level} /><p className="text-sm text-gray-700">{LEVEL_ACTION[agg.final.level]}</p></div>
        {(agg.final.level === "MEDIO" || agg.final.level === "ALTO" || agg.final.level === "MUY_ALTO") && (
          <p className="mt-2 text-xs text-gray-500">El nivel obtenido obliga a elaborar un Programa de intervención (numeral 8.4): áreas y trabajadores sujetos, tipo de acciones, fechas, control de avances, evaluación posterior y responsable.</p>
        )}
      </Panel>

      {ev.includeGuideI && req > 0 && (
        <section className="card border-red-200 bg-red-50 p-5">
          <h2 className="flex items-center gap-1.5 font-semibold text-red-800">Atención prioritaria · Guía I <Help id="cartera.guia1" /></h2>
          <p className="mt-1 text-sm text-red-800">{req} {req === 1 ? "trabajador requiere" : "trabajadores requieren"} valoración clínica. {GUIA_I_ACTION}</p>
        </section>
      )}

      {priority.length === 0 && <Empty>Ningún dominio está en nivel medio o superior en esta selección. Mantén la difusión de la política de prevención.</Empty>}
      {/* En papel el plan va como tabla: los renglones se acomodan solos y no quedan hojas a medias */}
      {priority.length > 0 && (
        <section className="card hidden p-0 print:block">
          <table className="w-full text-sm">
            <thead className="border-b border-line"><tr><th className="th w-8">#</th><th className="th w-[24%]">Dominio</th><th className="th w-[14%]">Nivel</th><th className="th">Acciones sugeridas</th></tr></thead>
            <tbody className="divide-y divide-gray-200">
              {priority.map((d, i) => {
                const iv = INTERVENTIONS[d.name];
                return (
                  <tr key={d.name} className="align-top">
                    <td className="td font-semibold tabular-nums">{i + 1}</td>
                    <td className="td"><div className="font-semibold text-ink">{d.name}</div><div className="text-[11px] text-gray-500">{d.category}</div><div className="mt-1 text-[11px] text-gray-600">{iv.focus}</div></td>
                    <td className="td"><Badge level={d.level} /><div className="mt-1 text-[11px] tabular-nums text-gray-500">{fmt1(d.mean)} pts<br />{d.hi}% alto+</div></td>
                    <td className="td">
                      <ul className="space-y-0.5 text-gray-800">{iv.actions.map((a) => <li key={a} className="flex gap-1.5"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: LEVEL_HEX[d.level] }} /><span>{a}</span></li>)}</ul>
                      <div className="mt-1 text-[11px] text-gray-500">Nivel de intervención: <b>{iv.level}</b>{d.level === "MUY_ALTO" || d.level === "ALTO" ? " · incluir evaluación específica y campaña de sensibilización" : ""}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      <div className="grid gap-4 lg:grid-cols-2 print:hidden">
        {priority.map((d, i) => {
          const iv = INTERVENTIONS[d.name];
          return (
            <section key={d.name} className="card overflow-hidden">
              <div className="h-1.5" style={{ background: LEVEL_HEX[d.level] }} />
              <div className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-gray-500">Prioridad {i + 1} · {d.category}</div>
                    <h3 className="text-base font-semibold">{d.name}</h3>
                  </div>
                  <div className="text-right"><Badge level={d.level} /><div className="mt-1 text-xs tabular-nums text-gray-500">{fmt1(d.mean)} pts · {d.hi}% alto+</div></div>
                </div>
                <p className="mt-2 text-sm text-gray-600">{iv.focus}</p>
                <ul className="mt-3 space-y-1.5 text-sm text-gray-800">
                  {iv.actions.map((a) => <li key={a} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: LEVEL_HEX[d.level] }} />{a}</li>)}
                </ul>
                <div className="mt-3 text-xs text-gray-500">Nivel de intervención sugerido: <b>{iv.level}</b>{d.level === "MUY_ALTO" || d.level === "ALTO" ? " · incluir evaluación específica y campaña de sensibilización" : ""}</div>
              </div>
            </section>
          );
        })}
      </div>
      {watch.length > 0 && (
        <Panel title="En observación" subtitle="Dominios con nivel bajo o nulo en promedio, pero con 25% o más de trabajadores en nivel alto">
          <ul className="space-y-1 text-sm">{watch.map((d) => <li key={d.name} className="flex items-center gap-2"><Badge level={d.level} />{d.name} — {d.hi}% en nivel alto o muy alto</li>)}</ul>
        </Panel>
      )}
    </div>
  );
}

/* ================= KPIs y KRIs ================= */
const LIGHT_STYLE: Record<Light, { bg: string; fg: string; label: string }> = {
  VERDE: { bg: "var(--lv-bajo)", fg: "var(--lv-bajo-ink)", label: "En control" },
  AMARILLO: { bg: "var(--lv-medio)", fg: "var(--lv-medio-ink)", label: "Vigilancia" },
  ROJO: { bg: "var(--lv-muyalto)", fg: "var(--lv-muyalto-ink)", label: "Acción inmediata" },
  SIN_DATOS: { bg: "var(--lv-none)", fg: "var(--lv-none-ink)", label: "Sin datos" },
};
const HIGHER_BETTER = new Set(["LR-03", "LR-06", "CC-04", "EO-01", "EI-02", "EI-03", "EI-04", "EI-05", "EI-06", "EI-08", "EI-09", "EI-10"]);
function Kpis({ kpis, filtered, hasPrev, history }: { kpis: Kpi[]; filtered: boolean; hasPrev: boolean; history?: { labels: string[]; byId: Record<string, (number | null)[]> } }) {
  const [open, setOpen] = useState<string | null>(null);
  const [light, setLight] = useState<Light | null>(null);
  const counts = (["ROJO", "AMARILLO", "VERDE", "SIN_DATOS"] as Light[]).map((l) => [l, kpis.filter((k) => k.light === l).length] as const);
  const shown = light ? kpis.filter((k) => k.light === light) : kpis;
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-4 p-4">
        {counts.map(([l, c]) => (
          <button key={l} type="button" disabled={!c} onClick={() => setLight(light === l ? null : l)} aria-pressed={light === l} title={c ? (light === l ? "Mostrar todos" : "Mostrar solo estos indicadores") : undefined}
            className={`flex items-center gap-2 rounded-full py-0.5 pl-0.5 pr-3 transition ${c ? "hover:bg-gray-100" : "opacity-60"} ${light === l ? "bg-brand-50 ring-1 ring-brand-600" : ""}`}>
            <span className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold" style={{ background: LIGHT_STYLE[l].bg, color: LIGHT_STYLE[l].fg }}>{c}</span>
            <span className="text-sm text-gray-700">{LIGHT_STYLE[l].label}</span>
          </button>
        ))}
        {light && <button type="button" onClick={() => setLight(null)} className="text-xs font-medium text-brand-700 hover:underline">Mostrar todos</button>}
        <p className="text-xs text-gray-500 md:ml-auto">
          Indicadores de encuesta: respetan los filtros{filtered ? " activos" : ""}. Indicadores de centro (capacitación, quejas, ATS, programa): todo el centro de trabajo.
          {!hasPrev && " Selecciona un periodo en “Comparar con” para ΔIGR, TRPA y EDI."}
        </p>
      </div>
      {([1, 2, 3, 4] as const).filter((dim) => shown.some((k) => k.dim === dim)).map((dim) => (
        <section key={dim} className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-gray-500">{dim} · {DIM_NAMES[dim]}{dim === 1 && <Help id="kpis" />}</h2>
          <div className="print-cols print-cols-3 grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
            {shown.filter((k) => k.dim === dim).map((k) => {
              const st = LIGHT_STYLE[k.light];
              const isOpen = open === k.id;
              return (
                <article key={k.id} className="card flex flex-col overflow-hidden">
                  <div className="h-1.5" style={{ background: st.bg }} />
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-gray-500">{k.id} · {k.short} · {k.type}{k.scope === "centro" ? " · centro" : ""}</div>
                        <h3 className="text-sm font-semibold leading-snug text-gray-900">{k.name} <Help className="ml-0.5" title={`${k.short} · ${k.name}`} text={<><p>{k.detail}.</p><p><b className="text-ink">Fórmula:</b> {k.formula}</p><p><b className="text-ink">Semáforo:</b> {k.thresholds}</p><p><b className="text-ink">Fuente:</b> {k.source} · {k.frequency}</p></>} /></h3>
                      </div>
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: st.bg, color: st.fg }}>{st.label}</span>
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-3xl font-bold tabular-nums text-gray-900">{k.display}</span>
                        {k.moe != null && (k.moe > 0.05
                          ? <span className="text-xs tabular-nums text-gray-500" title={`Margen de error al 95% con ${k.n} respuestas`}>± {fmt1(k.moe)}</span>
                          : <span className="text-xs text-gray-500" title="Se evaluó a toda la plantilla: sin error de muestreo">censo</span>)}
                      </div>
                      {history && k.scope === "encuesta" && history.byId[k.id] && <Sparkline values={history.byId[k.id]} labels={history.labels} invert={HIGHER_BETTER.has(k.id)} />}
                    </div>
                    <p className="mt-1 text-xs text-gray-600">{k.detail}</p>
                    {k.change && <ChangeNote c={k.change} />}
                    <button className="mt-auto pt-3 text-left text-xs font-medium text-brand-700 hover:underline print:hidden" onClick={() => setOpen(isOpen ? null : k.id)}>
                      {isOpen ? "Ocultar ficha técnica" : "Ver ficha técnica"}
                    </button>
                    {isOpen && (
                      <dl className="mt-2 space-y-1.5 rounded-lg bg-gray-50 p-3 text-xs text-gray-700">
                        <div><dt className="font-semibold">Fórmula</dt><dd>{k.formula}</dd></div>
                        <div><dt className="font-semibold">Frecuencia</dt><dd>{k.frequency}</dd></div>
                        <div><dt className="font-semibold">Fuente</dt><dd>{k.source}</dd></div>
                        <div><dt className="font-semibold">Umbrales</dt><dd>{k.thresholds}</dd></div>
                      </dl>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ================= Análisis avanzado ================= */
function Analisis({ g, agg, prev, fRecs, fScores, dimensions, minGroup }: {
  g: GuideT; agg: AggT; prev?: Prev; fRecs: Rec[]; fScores: ScoreResult[]; dimensions: { key: string; label: string }[]; minGroup: number;
}) {
  const usable = dimensions.filter(({ key }) => new Set(fRecs.map((r) => r.d[key])).size > 1);
  const [dim, setDim] = useState(usable.find((u) => u.key === "departamento")?.key ?? usable[0]?.key ?? "departamento");
  const groups = useMemo(() => {
    const m: Record<string, ScoreResult[]> = {};
    fRecs.forEach((r, i) => { if (r.d[dim] !== "Sin dato") (m[r.d[dim]] ??= []).push(fScores[i]); });
    return Object.entries(m).map(([name, scores]) => ({ name, scores }));
  }, [fRecs, fScores, dim]);
  const items = useMemo(() => Array.from({ length: g.items }, (_, i) => {
    const n = i + 1;
    let pts = 0;
    for (const r of fRecs) { const v = r.it[i]; if (v !== null && v !== undefined) pts += g.inverse.has(n) ? v : 4 - v; }
    return { n, text: g.text(n), points: pts };
  }), [fRecs, g]);
  const label = dimensions.find((d) => d.key === dim)?.label ?? "Grupo";
  // En papel: tarjetas más compactas para que el análisis quepa en dos hojas sin huecos grandes
  const pp = "print:p-3";
  return (
    <div className="space-y-4 print:space-y-3">
      {prev ? (
        <Panel className={pp} title={`¿Qué cambió entre “${prev.name}” y este periodo?`} subtitle="Cascada de la calificación final: cuánto aportó cada dominio al cambio (mismos filtros en ambos periodos)">
          <Waterfall prevName={prev.name} prevFinal={prev.final} nowFinal={agg.final.mean}
            deltas={agg.domains.map((d) => ({ name: d.name, delta: d.mean - (prev.domains[d.name] ?? 0) }))} />
        </Panel>
      ) : (
        <div className="card p-4 text-sm text-gray-600 print:hidden">Selecciona un periodo en <b>Comparar con</b> para ver la cascada de cambios entre evaluaciones.</div>
      )}
      <div className="grid gap-4 xl:grid-cols-2 print:gap-3">
        <Panel className={pp} title="Mapa demanda–control" subtitle={`Modelo de Karasek: grupos con mucha carga y poco control están en alta tensión. Tamaño = respuestas; color = nivel de la calificación final. Agrupado por ${label.toLowerCase()}`}
          right={usable.length > 0 && <select className="input w-48 print:hidden" value={dim} onChange={(e) => setDim(e.target.value)}>{usable.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</select>}>
          <DemandControl g={g} groups={groups} minGroup={minGroup} />
          <p className="mt-1 text-xs text-gray-500">Líneas punteadas: inicio del nivel alto según la norma en Carga de trabajo y en Falta de control. Grupos con menos de {minGroup} respuestas se omiten.</p>
        </Panel>
        <Panel className={pp} title="Distribución de calificaciones individuales" subtitle="Cuántos trabajadores hay en cada rango de puntos; el fondo marca los niveles de la norma">
          <FinalHistogram g={g} finals={fScores.map((s) => s.final)} mean={agg.final.mean} prevMean={prev?.final} />
          <p className="mt-1 text-xs text-gray-500">Un promedio medio puede esconder dos grupos: muchos en nivel bajo y un grupo en muy alto. Esta gráfica lo muestra.</p>
        </Panel>
      </div>
      <Panel className={pp} title="Pareto de reactivos" subtitle="Qué reactivos concentran el riesgo; en rojo, los que suman el 80% de los puntos">
        <ItemPareto items={items} />
      </Panel>
      <Panel className={`${pp} print-keep`} title="Relación entre dominios" subtitle="Correlación entre las calificaciones individuales (r de −1 a 1). Rojo: suben juntos; verde azulado: uno sube cuando el otro baja">
        <CorrelationMatrix g={g} scores={fScores} />
      </Panel>
    </div>
  );
}

/* ================= Precisión estadística ================= */
function ChangeNote({ c }: { c: { delta: number; p: number; significant: boolean; unit: string } }) {
  return (
    <p className={`mt-1.5 inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${c.significant ? "bg-brand-50 text-brand-700" : "bg-gray-100 text-gray-600"}`}
      title={`p = ${c.p < 0.001 ? "< 0.001" : c.p.toFixed(3)} (prueba de diferencia al 95%)`}>
      {c.delta > 0 ? "▲" : c.delta < 0 ? "▼" : "="} {c.delta > 0 ? "+" : ""}{fmt1(c.delta)} {c.unit} vs periodo anterior · {c.significant ? "cambio real" : "dentro del margen de error"}
    </p>
  );
}
function FinalPrecision({ finals, headcount, prev }: { finals: number[]; headcount: number; prev?: Prev }) {
  const moe = meanMoe(finals, headcount || undefined);
  const ch = prev ? meanChange(finals, prev.finals) : null;
  return (
    <div className="mt-2 space-y-1 text-center text-xs text-gray-500">
      {headcount > 0 && finals.length >= headcount
        ? <div>Se evaluó a toda la plantilla: el resultado no tiene error de muestreo.</div>
        : moe !== null && <div>Margen de error: <b className="text-gray-700">± {fmt1(moe)} pts</b> (95%, {headcount ? `${finals.length} de ${headcount} trabajadores` : `${finals.length} respuestas; plantilla del grupo desconocida`})</div>}
      {ch && <ChangeNote c={{ ...ch, unit: "pts" }} />}
    </div>
  );
}

/* ================= Prioridad por área ================= */
function Priority({ fRecs, fScores, areaHeadcount, headcount, total, minGroup, onPick }: {
  fRecs: Rec[]; fScores: ScoreResult[]; areaHeadcount: Record<string, number>; headcount: number; total: number; minGroup: number; onPick: (a: string) => void;
}) {
  const { show, hide } = useTip();
  const groups: Record<string, ScoreResult[]> = {};
  fRecs.forEach((r, i) => { if (r.d.departamento !== "Sin dato") (groups[r.d.departamento] ??= []).push(fScores[i]); });
  const scale = total ? Math.max(1, headcount / total) : 1;
  const rows = Object.entries(groups).filter(([, v]) => v.length >= minGroup).map(([name, v]) => {
    const hi = v.filter((s) => s.finalLevel === "ALTO" || s.finalLevel === "MUY_ALTO").length;
    const plant = areaHeadcount[name] > 0 ? areaHeadcount[name] : Math.round(v.length * scale);
    const ci = wilson(hi, v.length, plant);
    const share = (hi / v.length) * 100;
    return { name, n: v.length, plant, exact: areaHeadcount[name] > 0, share, ci, exposed: (share / 100) * plant };
  }).sort((a, b) => b.exposed - a.exposed);
  if (rows.length < 2) return null;
  const max = Math.max(...rows.map((r) => (r.ci ? (r.ci[1] / 100) * r.plant : r.exposed)));
  return (
    <Panel title="Dónde intervenir primero" subtitle="Personas en nivel alto o muy alto estimadas por área = % en Alto+ × plantilla del área. La línea es el margen de error al 95%"
      right={<span className="text-xs text-gray-500 print:hidden">Clic en un área para filtrar</span>} className="print-break">
      <div className="space-y-1.5">
        {rows.map((r, i) => {
          const lo = r.ci ? (r.ci[0] / 100) * r.plant : r.exposed, up = r.ci ? (r.ci[1] / 100) * r.plant : r.exposed;
          return (
            <button key={r.name} type="button" onClick={() => onPick(r.name)}
              className="grid w-full grid-cols-[1.5rem_minmax(0,11rem)_1fr_9rem] items-center gap-3 rounded px-1 py-1 text-left text-sm hover:bg-gray-50"
              onMouseMove={(e) => show(e, <><b>{r.name}</b><br />{fmt1(r.share)}% en Alto+ ({r.ci ? `${fmt1(r.ci[0])}–${fmt1(r.ci[1])}%` : "—"})<br />Plantilla {r.plant}{r.exact ? "" : " (estimada)"} · {r.n} respuestas<br />≈ {Math.round(r.exposed)} personas ({Math.round(lo)}–{Math.round(up)})</>)} onMouseLeave={hide}>
              <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${i < 2 ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-600"}`}>{i + 1}</span>
              <span className="truncate text-ink">{r.name}</span>
              <span className="relative block h-5">
                <span className="absolute inset-y-0 left-0 rounded-r" style={{ width: `${(r.exposed / max) * 100}%`, background: i < 2 ? "var(--risk-4)" : "var(--risk-3)" }} />
                <span className="absolute top-1/2 h-px -translate-y-1/2" style={{ left: `${(lo / max) * 100}%`, width: `${((up - lo) / max) * 100}%`, background: "var(--ink)" }} />
                <span className="absolute top-1/2 h-2.5 w-px -translate-y-1/2" style={{ left: `${(lo / max) * 100}%`, background: "var(--ink)" }} />
                <span className="absolute top-1/2 h-2.5 w-px -translate-y-1/2" style={{ left: `${(up / max) * 100}%`, background: "var(--ink)" }} />
              </span>
              <span className="text-right tabular-nums"><b className="text-ink">≈ {Math.round(r.exposed)}</b> <span className="text-xs text-gray-500">de {r.plant}{r.exact ? "" : "*"} · {fmt1(r.share)}%</span></span>
            </button>
          );
        })}
      </div>
      {rows.some((r) => !r.exact) && <p className="mt-2 text-xs text-gray-500">* Plantilla estimada con la proporción de respuestas. Captura la plantilla por área en “Gestión preventiva” para un cálculo exacto.</p>}
    </Panel>
  );
}

/* ================= Participación por área ================= */
function Participation({ records, scores, guide, areaHeadcount, minGroup, onPick }: { records: Rec[]; scores: ScoreResult[]; guide: GuideId; areaHeadcount: Record<string, number>; minGroup: number; onPick: (area: string) => void }) {
  const areas = Object.keys(areaHeadcount);
  if (!areas.length) return (
    <div className="card mb-4 p-4 text-sm text-gray-600">Captura la <b>plantilla por área</b> en “Gestión preventiva” para ver la participación, el margen de error y la representatividad de cada área.</div>
  );
  const rows = areas.map((a) => {
    const idx = records.map((r, i) => (r.d.departamento === a ? i : -1)).filter((i) => i >= 0);
    const plant = areaHeadcount[a], n = idx.length;
    const need = guide === "GUIA_III" ? sampleSize(plant) : plant;
    const moe = n >= 2 ? meanMoe(idx.map((i) => scores[i].final), plant) : null;
    return { a, plant, n, need, part: plant ? (n / plant) * 100 : 0, moe, ok: n >= need };
  }).sort((x, y) => x.part - y.part);
  return (
    <Panel title="Participación y representatividad por área" subtitle={`Respuestas contra la plantilla de cada área. ${guide === "GUIA_III" ? "Muestra requerida con la fórmula de la norma aplicada a cada área." : "Guía II: se aplica a todos los trabajadores."}`} className="mb-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead className="border-b border-line"><tr><th className="th">Área</th><th className="th text-right">Plantilla</th><th className="th text-right">Respuestas</th><th className="th w-1/3">Participación</th><th className="th text-right">Margen ±</th><th className="th">Representativa</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r) => (
              <tr key={r.a}>
                <td className="td text-ink">{r.n ? <button type="button" className="text-left font-medium text-brand-700 hover:underline" title={`Ver los resultados solo de ${r.a}`} onClick={() => onPick(r.a)}>{r.a}</button> : r.a}</td>
                <td className="td text-right tabular-nums">{r.plant}</td>
                <td className="td text-right tabular-nums">{r.n}</td>
                <td className="td"><div className="flex items-center gap-2"><div className="h-2.5 flex-1 rounded-full bg-gray-100"><div className="h-full rounded-full" style={{ width: `${Math.min(100, r.part)}%`, background: r.ok ? "var(--risk-0)" : "var(--lv-medio)" }} /></div><span className="w-12 text-right text-xs tabular-nums">{Math.round(r.part)}%</span></div></td>
                <td className="td text-right tabular-nums">{r.moe === null ? "—" : `${fmt1(r.moe)} pts`}</td>
                <td className="td text-sm">{r.n < minGroup ? <span className="text-gray-500">Grupo pequeño</span> : r.ok ? <span className="text-green-700">Sí ✓</span> : <span className="text-amber-600">Faltan {r.need - r.n}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-500">Haga clic en un área para ver sus resultados (se aplica el filtro de Área). Margen ±: incertidumbre de la calificación final promedio del área al 95%, con corrección por población finita.</p>
    </Panel>
  );
}
