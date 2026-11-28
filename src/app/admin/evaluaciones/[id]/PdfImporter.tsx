"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { GuideId } from "@/lib/nom035/guides";
import { maskConditional, scoreWorker } from "@/lib/nom035/score";
import { evaluateG1 } from "@/lib/nom035/guia1";
import type { NormalizedResponse } from "@/lib/nom035/importer";
import { blankItems, compareReported, extractPdfText, parseBatchReadme, parseG1, parseG3, toNormalized, type PdfG1, type PdfG3 } from "@/lib/nom035/pdfImporter";
import { importResponses } from "./import-actions";

type Worker = { key: string; group: string; folio: string; g3: PdfG3 | null; g1: PdfG1 | null; issues: string[]; diffs: string[]; requiresEvaluation: boolean };
type Group = { group: string; batches: string[]; evaluatedAt: Date | null; workers: Worker[] };

const dirOf = (f: File) => (f.webkitRelativePath || f.name).split("/").slice(0, -1).join("/");

export default function PdfImporter({ evaluationId, guide, existing = 0 }: { evaluationId: string; guide: GuideId; existing?: number }) {
  const router = useRouter();
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFiles(list: FileList | File[]) {
    setMsg(null); setGroups(null);
    const files = [...list];
    try {
      // README.md por carpeta → lote; las carpetas de Guía III y Guía I de la misma aplicación comparten grupo
      const folderInfo = new Map<string, ReturnType<typeof parseBatchReadme>>();
      for (const f of files.filter((f) => /^readme\.md$/i.test(f.name))) folderInfo.set(dirOf(f), parseBatchReadme(await f.text()));
      const pdfs = files.filter((f) => /^00[23]-\d+\.pdf$/i.test(f.name));
      if (!pdfs.length) throw new Error("No se encontraron PDF con nombre 002-NNNNNNN.pdf (Guía III) o 003-NNNNNNN.pdf (Guía I).");

      const byGroup = new Map<string, Group>();
      const seen = new Set<string>();
      for (let i = 0; i < pdfs.length; i++) {
        const f = pdfs[i];
        setProgress(`Leyendo ${i + 1} de ${pdfs.length}…`);
        const info = folderInfo.get(dirOf(f)) ?? null;
        const groupKey = info?.group ?? "Sin lote";
        const [, kind, folio] = f.name.match(/^(00[23])-(\d+)/)!;
        const id = `${groupKey}|${kind}|${folio}`;
        if (seen.has(id)) throw new Error(`El folio ${folio} aparece dos veces${info ? ` en el lote ${groupKey}` : ""}. Suba un grupo a la vez, o elija la carpeta completa para que se lean los README de cada lote.`);
        seen.add(id);
        const g = byGroup.get(groupKey) ?? { group: groupKey, batches: [], evaluatedAt: null, workers: [] };
        byGroup.set(groupKey, g);
        if (info && !g.batches.includes(info.batch)) g.batches.push(info.batch);
        if (info?.evaluatedAt && (!g.evaluatedAt || info.evaluatedAt < g.evaluatedAt)) g.evaluatedAt = info.evaluatedAt;
        let w = g.workers.find((x) => x.folio === folio);
        if (!w) g.workers.push((w = { key: `${groupKey}|${folio}`, group: groupKey, folio, g3: null, g1: null, issues: [], diffs: [], requiresEvaluation: false }));
        const text = await extractPdfText(new Uint8Array(await f.arrayBuffer()));
        if (kind === "002") w.g3 = parseG3(text);
        else w.g1 = parseG1(text);
      }

      for (const g of byGroup.values()) {
        g.workers.sort((a, b) => a.folio.localeCompare(b.folio));
        for (const w of g.workers) {
          if (w.g3) {
            const s = scoreWorker("GUIA_III", maskConditional("GUIA_III", w.g3.items, w.g3.servesClients, w.g3.isBoss));
            const { diffs, missing } = compareReported(w.g3.reported, s);
            w.diffs = diffs;
            if (missing.length) w.issues.push(`El PDF de origen no imprime: ${missing.join(", ")} (calculado: ${missing.map((d) => s.domains[d]).join(", ")})`);
            const blank = blankItems(w.g3);
            if (blank.length) w.issues.push(`Reactivos sin respuesta: ${blank.join(", ")}`);
            if (w.g3.mismatches.length) w.issues.push(`La X no coincide con el listado del PDF en: ${w.g3.mismatches.join(", ")}`);
            w.issues.push(...w.g3.warnings);
          } else w.issues.push("Falta el PDF de Guía III (002); no se importará.");
          if (w.g1) {
            w.requiresEvaluation = evaluateG1(w.g1.g1).requiresEvaluation;
            if (w.g1.reportedRequiresEvaluation !== null && w.g1.reportedRequiresEvaluation !== w.requiresEvaluation) w.diffs.push(`Guía I: PDF "${w.g1.reportedResult}"`);
            w.issues.push(...w.g1.warnings);
          } else w.issues.push("Falta el PDF de Guía I (003).");
        }
      }
      setGroups([...byGroup.values()].sort((a, b) => a.group.localeCompare(b.group)));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudieron leer los PDF.");
    } finally {
      setProgress(null);
    }
  }

  async function upload(g: Group) {
    const batch = g.group === "Sin lote" ? "PDF" : `Lote ${g.group} (PDF)`;
    const rows: NormalizedResponse[] = g.workers.filter((w) => w.g3).map((w) => ({ ...toNormalized(w.g3!, w.g1, g.evaluatedAt), batch }));
    if (existing > 0 && !window.confirm(`Esta evaluación ya tiene ${existing} respuestas importadas. ¿Agregar otras ${rows.length}? (Si es el mismo lote, primero elimine las importadas para no duplicar.)`)) return;
    setBusy(true);
    let total = 0;
    for (let i = 0; i < rows.length; i += 100) {
      const res = await importResponses(evaluationId, "GUIA_III", rows.slice(i, i + 100));
      if ("error" in res && res.error) { setMsg(res.error); setBusy(false); return; }
      total += res.ok ?? 0;
    }
    setBusy(false);
    setGroups((gs) => gs?.filter((x) => x !== g) ?? null);
    setMsg(`Se importaron ${total} respuestas del lote ${g.group} y se calcularon con las reglas oficiales.`);
    router.refresh();
  }

  if (guide !== "GUIA_III") return <p className="text-sm text-gray-600">Los PDF de la otra plataforma contienen la Guía III (72 reactivos); esta evaluación es Guía II.</p>;

  return (
    <div className="space-y-3">
      <input ref={filesRef} type="file" accept=".pdf,.md" multiple className="sr-only" aria-label="Archivos PDF"
        onChange={(e) => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = ""; }} />
      <input ref={folderRef} type="file" multiple className="sr-only" aria-label="Carpeta con PDF"
        {...({ webkitdirectory: "" } as Record<string, string>)}
        onChange={(e) => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = ""; }} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={!!progress || busy} onClick={() => folderRef.current?.click()}>Elegir carpeta</button>
        <button type="button" className="btn-secondary" disabled={!!progress || busy} onClick={() => filesRef.current?.click()}>Elegir archivos PDF</button>
      </div>
      <p className="text-xs text-gray-500">Elija la carpeta que contiene los grupos (con sus README.md) para que se tome el lote y la fecha de aplicación. Los PDF se leen en este navegador; solo se envían las respuestas.</p>
      {progress && <p className="text-sm text-gray-700">{progress}</p>}

      {groups?.map((g) => {
        const importable = g.workers.filter((w) => w.g3);
        const withDiffs = g.workers.filter((w) => w.diffs.length);
        const withIssues = g.workers.filter((w) => w.issues.length);
        const ats = g.workers.filter((w) => w.requiresEvaluation);
        return (
          <div key={g.group} className="space-y-2 rounded-lg bg-gray-50 p-3 text-sm">
            <p>
              Lote <b>{g.group}</b>{g.evaluatedAt && <> · aplicado el <b>{g.evaluatedAt.toLocaleDateString("es-MX")}</b></>} · <b>{importable.length}</b> trabajadores con Guía III ·{" "}
              {g.workers.filter((w) => w.g1).length} con Guía I · <b>{ats.length}</b> requieren valoración clínica
            </p>
            <p className={withDiffs.length ? "text-red-600" : "text-green-700"}>
              {withDiffs.length ? `${withDiffs.length} PDF con calificación distinta a la calculada; revíselos antes de importar.` : `Las calificaciones impresas coinciden con las calculadas en los ${importable.length} PDF.`}
            </p>
            {(withDiffs.length > 0 || withIssues.length > 0) && (
              <details>
                <summary className="cursor-pointer text-gray-700">Detalle por folio ({new Set([...withDiffs, ...withIssues]).size})</summary>
                <ul className="mt-1 space-y-1">
                  {g.workers.filter((w) => w.diffs.length || w.issues.length).map((w) => (
                    <li key={w.key}><b>{w.folio}</b>: {[...w.diffs.map((d) => `⚠ ${d}`), ...w.issues].join(" · ")}</li>
                  ))}
                </ul>
              </details>
            )}
            <button className="btn-primary" disabled={busy || !importable.length} onClick={() => upload(g)}>{busy ? "Importando…" : `Importar ${importable.length} respuestas`}</button>
          </div>
        );
      })}
      {msg && <p className="text-sm text-gray-700">{msg}</p>}
    </div>
  );
}
