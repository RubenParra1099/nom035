/**
 * Lee una carpeta de PDF exportados por otra plataforma (002-*.pdf = Guía III, 003-*.pdf = Guía I),
 * los califica con el motor propio y reporta las diferencias contra las calificaciones impresas.
 *
 *   npx tsx scripts/compare-pdfs.ts "<carpeta>" [<carpeta> …]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { blankItems, compareReported, extractPdfText, parseG1, parseG3, type PdfG1, type PdfG3 } from "../src/lib/nom035/pdfImporter";
import { maskConditional, scoreWorker } from "../src/lib/nom035/score";
import { evaluateG1 } from "../src/lib/nom035/guia1";

const dirs = process.argv.slice(2);
if (!dirs.length) {
  console.error('Uso: npx tsx scripts/compare-pdfs.ts "<carpeta>" [...]');
  process.exit(1);
}

const pdfs = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? pdfs(p) : /^00[23]-\d+\.pdf$/i.test(f) ? [p] : [];
  });

const distinct: Record<string, Map<string, number>> = {};
const totals = { g3: 0, g3ok: 0, g1: 0, g1ok: 0, crossMismatch: 0, warnings: 0 };

async function main() {
  for (const dir of dirs) {
    const files = pdfs(dir);
    const byFolder = new Map<string, { g3: Map<string, string>; g1: Map<string, string> }>();
    for (const f of files) {
      const folder = path.dirname(f);
      if (!byFolder.has(folder)) byFolder.set(folder, { g3: new Map(), g1: new Map() });
      const [, kind, folio] = path.basename(f).match(/^(00[23])-(\d+)/)!;
      byFolder.get(folder)![kind === "002" ? "g3" : "g1"].set(folio, f);
    }

    for (const [folder, { g3: g3Files, g1: g1Files }] of byFolder) {
      console.log(`\n=== ${path.basename(folder)}  (${g3Files.size} Guía III, ${g1Files.size} Guía I)`);
      const folios = [...new Set([...g3Files.keys(), ...g1Files.keys()])].sort();
      for (const folio of folios) {
        const issues: string[] = [];
        let g3: PdfG3 | null = null,
          g1: PdfG1 | null = null;
        if (g3Files.has(folio)) {
          g3 = parseG3(await extractPdfText(new Uint8Array(readFileSync(g3Files.get(folio)!))));
          totals.g3++;
          const s = scoreWorker("GUIA_III", maskConditional("GUIA_III", g3.items, g3.servesClients, g3.isBoss));
          const { diffs, missing } = compareReported(g3.reported, s);
          if (missing.length) issues.push(`el PDF de origen no imprime el dominio: ${missing.join(", ")} (motor: ${missing.map((d) => s.domains[d]).join(", ")})`);
          const blank = blankItems(g3);
          if (blank.length) issues.push(`reactivos sin X: ${blank.join(", ")}`);
          if (g3.mismatches.length) {
            issues.push(`X ≠ listado en reactivos ${g3.mismatches.join(", ")}`);
            totals.crossMismatch++;
          }
          if (diffs.length) issues.push(`Guía III: ${diffs.join("; ")}`);
          else totals.g3ok++;
          totals.warnings += g3.warnings.length;
          issues.push(...g3.warnings);
          for (const [k, v] of Object.entries(g3.rawDemographics)) {
            distinct[k] ??= new Map();
            distinct[k].set(v, (distinct[k].get(v) ?? 0) + 1);
          }
          console.log(`  ${folio}  G3 total ${s.final} (${s.finalLevel})  clientes=${g3.servesClients} jefe=${g3.isBoss}`);
        }
        if (g1Files.has(folio)) {
          g1 = parseG1(await extractPdfText(new Uint8Array(readFileSync(g1Files.get(folio)!))));
          totals.g1++;
          const e = evaluateG1(g1.g1);
          if (g1.reportedRequiresEvaluation !== e.requiresEvaluation) issues.push(`Guía I: PDF "${g1.reportedResult}" vs motor requiere=${e.requiresEvaluation}`);
          else totals.g1ok++;
          issues.push(...g1.warnings);
          const yes = g1.g1.map((v, i) => (v ? i + 1 : 0)).filter(Boolean);
          console.log(`  ${folio}  G1 ${e.requiresEvaluation ? "REQUIERE VALORACIÓN" : "no requiere"}${yes.length ? ` (sí en ${yes.join(",")})` : ""}`);
        }
        if (g3 && g1 && JSON.stringify(g3.demographics) !== JSON.stringify(g1.demographics)) issues.push("los datos del evaluado no coinciden entre Guía III y Guía I");
        for (const i of issues) console.log(`      ⚠ ${i}`);
      }
    }
  }
}

main().then(() => {
  console.log("\n=== Resumen");
  console.log(`Guía III: ${totals.g3ok}/${totals.g3} coinciden con la calificación impresa; ${totals.crossMismatch} con X distinta al listado; ${totals.warnings} avisos de lectura`);
  console.log(`Guía I:   ${totals.g1ok}/${totals.g1} coinciden con el resultado impreso`);
  console.log("\n=== Valores distintos en los datos del evaluado (para mapear a catálogos)");
  for (const [k, m] of Object.entries(distinct)) {
    if (k === "departamento" || k === "ocupacion") {
      console.log(`${k}: ${m.size} valores distintos`);
      continue;
    }
    console.log(
      `${k}: ${[...m]
        .sort((a, b) => b[1] - a[1])
        .map(([v, n]) => `${v} (${n})`)
        .join(" | ")}`,
    );
  }
});
