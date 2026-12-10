"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { distributeByMonth } from "../../actions";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Reparte al azar todas las respuestas de la evaluación entre varios meses, como una sola aplicación por mes. */
export default function DistributeMonths({ evaluationId, total }: { evaluationId: string; total: number }) {
  const router = useRouter();
  const now = new Date();
  const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const [label, setLabel] = useState("Aplicación");
  const [rows, setRows] = useState([{ month: ym(now), n: total }]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const sum = rows.reduce((t, r) => t + (r.n || 0), 0);
  const set = (i: number, v: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...v } : r)));
  const add = () => {
    const last = rows.at(-1)?.month ?? ym(now);
    const [y, m] = last.split("-").map(Number);
    setRows((rs) => [...rs, { month: ym(new Date(y, m, 1)), n: Math.max(0, total - sum) }]);
  };
  const monthName = (v: string) => { const [y, m] = v.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };

  function run() {
    const resumen = rows.filter((r) => r.n > 0).map((r) => `${r.n} en ${monthName(r.month)}`).join(", ");
    if (!confirm(`Se juntarán las ${total} respuestas en “${label}” y se repartirán al azar: ${resumen}. Las fechas originales se reemplazan y no se pueden recuperar. ¿Continuar?`)) return;
    setMsg(null);
    start(async () => {
      const r = await distributeByMonth(evaluationId, label, rows);
      if ("error" in r) setMsg({ ok: false, text: r.error ?? "No se pudo repartir." });
      else { setMsg({ ok: true, text: `Listo: ${r.ok} respuestas repartidas en ${rows.filter((x) => x.n > 0).length} meses.` }); router.refresh(); }
    });
  }

  return (
    <details className="card p-5">
      <summary className="cursor-pointer font-semibold">Repartir respuestas por mes</summary>
      <p className="mt-1 text-xs text-gray-500">Junta todas las respuestas en una sola aplicación y las asigna al azar a los meses indicados, con una fecha aleatoria dentro de cada mes. En el tablero se filtran con “Aplicación” y el reporte toma el nombre del mes filtrado.</p>
      <div className="mt-3 space-y-2">
        <label className="flex flex-wrap items-center gap-2 text-sm">Nombre de la aplicación
          <input className="input w-56" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} />
        </label>
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <input type="month" className="input w-44" value={r.month} max={ym(now)} onChange={(e) => set(i, { month: e.target.value })} aria-label="Mes" />
            <input type="number" min={0} className="input w-24 text-right" value={r.n} onChange={(e) => set(i, { n: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} aria-label="Respuestas" />
            <span className="text-gray-500">respuestas</span>
            {rows.length > 1 && <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Quitar</button>}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button type="button" className="btn-secondary" onClick={add}>+ Agregar mes</button>
          <span className={sum === total ? "text-gray-600" : "text-red-600"}>Suma: {sum} de {total}</span>
          <button type="button" className="btn-primary" disabled={pending || sum !== total || !total} onClick={run}>{pending ? "Repartiendo…" : "Repartir"}</button>
        </div>
        {msg && <p className={`text-sm ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.text}</p>}
      </div>
    </details>
  );
}
