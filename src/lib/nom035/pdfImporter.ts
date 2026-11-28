import { ANSWERS, C, D, GUIA_III, Level } from "./guides";
import { G1_KEYS, NormalizedResponse } from "./importer";
import type { ScoreResult } from "./score";
import { JORNADA_DIURNA, DEMO_QUESTIONS, TIEMPOS } from "./demographics";

/**
 * Lector de los PDF individuales que exporta otra plataforma (TCPDF): un PDF por trabajador,
 * "002-NNNNNNN.pdf" = Guía III y "003-NNNNNNN.pdf" = Guía I del mismo folio.
 * Las respuestas vienen como una "X" en la columna de la opción, así que se leen por coordenadas.
 */

/** Fragmento de texto con su posición (puntos PDF, y crece hacia arriba). */
export interface PdfText { page: number; x: number; y: number; str: string }

export interface PdfReported {
  final: number | null;
  finalLevel: Level | null;
  categories: Record<string, number>;
  domains: Record<string, number>;
}

export interface PdfG3 {
  demographics: Record<string, string | null>;
  /** Datos tal cual vienen en el PDF, para revisar el mapeo a los catálogos. */
  rawDemographics: Record<string, string>;
  items: Record<number, number | null>;
  servesClients: boolean | null;
  isBoss: boolean | null;
  /** Calificaciones impresas por la plataforma de origen. */
  reported: PdfReported;
  /** Reactivos donde la "X" no coincide con la respuesta del listado "Respuestas por Categoría". */
  mismatches: number[];
  warnings: string[];
}

export interface PdfG1 {
  demographics: Record<string, string | null>;
  g1: (boolean | null)[];
  /** "Resultado:" impreso, p. ej. "No requiere una valoración clínica." */
  reportedResult: string | null;
  reportedRequiresEvaluation: boolean | null;
  warnings: string[];
}

const near = (a: number, b: number, tol = 3) => Math.abs(a - b) <= tol;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const byReading = (a: PdfText, b: PdfText) => a.page - b.page || b.y - a.y || a.x - b.x;

const LEVEL_BY_TEXT: Record<string, Level> = { "nulo o despreciable": "NULO", bajo: "BAJO", medio: "MEDIO", alto: "ALTO", "muy alto": "MUY_ALTO" };

/** Une los renglones de una celda: el valor y los fragmentos siguientes en la misma columna sin etiqueta a su izquierda. */
function cellText(items: PdfText[], first: PdfText, labelX: number): string {
  const parts = [first.str];
  let y = first.y;
  for (;;) {
    const next = items.find((t) => t.page === first.page && near(t.x, first.x, 4) && t.y < y && y - t.y <= 14);
    if (!next || items.some((t) => t.page === first.page && near(t.y, next.y, 1) && near(t.x, labelX, 6))) break;
    parts.push(next.str);
    y = next.y;
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------- datos del evaluado

const DEMO_LABELS: Record<string, string> = {
  "Género:": "genero", "Edad:": "edad", "Estado Civil:": "estadoCivil", "Nivel de Estudios:": "estudios",
  "Ocupación/Puesto:": "ocupacion", "Departamento:": "departamento", "Puesto:": "puesto", "Contrato:": "contrato",
  "Tipo de personal:": "tipoPersonal", "Tipo de jornada:": "jornada", "Rotación de Turnos:": "rotacion",
  "Puesto actual:": "tiempoPuesto", "Experiencia Laboral:": "experiencia",
};

function readDemographics(items: PdfText[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const label of items.filter((t) => t.page === 1 && DEMO_LABELS[t.str])) {
    const value = items
      .filter((t) => t.page === 1 && near(t.y, label.y, 1.5) && t.x > label.x + 60 && t.x < label.x + 200 && !DEMO_LABELS[t.str])
      .sort((a, b) => a.x - b.x)[0];
    if (value) out[DEMO_LABELS[label.str]] = cellText(items, value, label.x);
  }
  return out;
}

function yearsBucket(v: string | undefined): string | null {
  if (!v) return null;
  const m = v.match(/(\d+)\s*(año|mes)/i);
  if (!m) return TIEMPOS.find((t) => norm(t) === norm(v)) ?? v;
  const years = /mes/i.test(m[2]) ? Number(m[1]) / 12 : Number(m[1]);
  if (years < 0.5) return TIEMPOS[0];
  if (years < 1) return TIEMPOS[1];
  if (years < 5) return TIEMPOS[2];
  if (years >= 25) return TIEMPOS[7];
  return TIEMPOS[2 + Math.floor(years / 5)];
}

function ageBucket(v: string | undefined): string | null {
  const n = Number(v);
  if (!v || !Number.isFinite(n)) return v ?? null;
  if (n >= 70) return "70 o más";
  const lo = Math.max(15, n - (n % 5));
  return `${lo}-${lo + 4}`;
}

/** Ajusta los valores del PDF a las cadenas de los catálogos de captura (para que se agrupen igual en los reportes). */
export function mapDemographics(raw: Record<string, string>): Record<string, string | null> {
  const option = (key: string, v: string | undefined) => {
    if (!v) return null;
    const opts = DEMO_QUESTIONS.find((q) => q.key === key)?.options ?? [];
    return opts.find((o) => norm(o) === norm(v)) ?? v;
  };
  const sexo = raw.genero ? (/^fem/i.test(raw.genero) ? "Mujer" : /^masc/i.test(raw.genero) ? "Hombre" : raw.genero) : null;
  const jornada = raw.jornada && /^\s*fijo\s+diurno/i.test(raw.jornada) ? JORNADA_DIURNA : (raw.jornada ?? null);
  return {
    sexo,
    edad: ageBucket(raw.edad),
    estadoCivil: option("estadoCivil", raw.estadoCivil),
    estudios: option("estudios", raw.estudios),
    departamento: raw.departamento ?? null,
    puesto: raw.puesto ?? null,
    contratacion: option("contratacion", raw.contrato),
    jornada,
    rotacion: option("rotacion", raw.rotacion?.replace(/^si$/i, "Sí")),
    tiempoPuesto: yearsBucket(raw.tiempoPuesto),
    experiencia: yearsBucket(raw.experiencia),
  };
}

// ---------------------------------------------------------------- Guía III

const DOMAIN_ORDER = [D.COND, D.CARGA, D.CONTROL, D.JORNADA, D.INTERF, D.LIDER, D.REL, D.VIOL, D.RECON, D.PERT];
const CATEGORY_ORDER = [C.AMB, C.FACT, C.ORG, C.LYR, C.ENT];

function readReported(items: PdfText[]): PdfReported {
  // La tabla de calificaciones termina donde empiezan las preguntas (primer encabezado "Siempre")
  const firstHeader = items.find((t) => t.str === "Siempre");
  const table = items.filter((t) => !firstHeader || byReading(t, firstHeader) < 0);
  const scores = table.filter((t) => /^\d+(\.\d+)?\s*\(/.test(t.str));
  const parse = (t: PdfText) => {
    const value = Number(t.str.match(/^[\d.]+/)![0]);
    const label = cellText(items, t, -100).match(/\(([^)]*)\)?/)?.[1]?.trim().toLowerCase() ?? "";
    return { value, level: LEVEL_BY_TEXT[label] ?? null };
  };
  // Se identifica cada renglón por su nombre: la plataforma de origen a veces omite alguno (p. ej. "Carga de trabajo")
  const nameOf = (score: PdfText, names: readonly string[], nameX: [number, number]) => {
    const label = table.find((t) => t.page === score.page && near(t.y, score.y, 1.5) && t.x >= nameX[0] && t.x < nameX[1]);
    if (!label) return null;
    const text = norm(cellText(table, label, -100));
    return names.find((n) => text.startsWith(norm(n)) || norm(n).startsWith(text)) ?? null;
  };
  const out: PdfReported = { final: null, finalLevel: null, categories: {}, domains: {} };
  for (const t of scores) {
    if (t.x < 250) {
      const d = nameOf(t, DOMAIN_ORDER, [0, 150]);
      if (d) out.domains[d] = parse(t).value;
    } else if (t.x < 440) {
      const c = nameOf(t, CATEGORY_ORDER, [240, 360]);
      if (c) out.categories[c] = parse(t).value;
    }
  }
  const total = scores.find((t) => t.x >= 440);
  if (total) ({ value: out.final, level: out.finalLevel } = parse(total));
  return out;
}

/** Columna de la "X": la opción cuyo encabezado está más cerca en x. */
function answerColumn(items: PdfText[], x: PdfText): number | null {
  const headers = items.filter((t) => t.page === x.page && ANSWERS.some((a) => a.startsWith(t.str)) && t.y > x.y && t.y - x.y < 400);
  // Centros por defecto del formato observado (Siempre … Nunca)
  const centers = [325, 373, 421, 469, 517];
  const siempre = headers.find((t) => t.str === "Siempre");
  const nunca = headers.find((t) => t.str === "Nunca");
  if (siempre && nunca) {
    const step = (nunca.x + 10 - (siempre.x + 13)) / 4;
    for (let i = 0; i < 5; i++) centers[i] = siempre.x + 13 + step * i;
  }
  let best = -1, dist = Infinity;
  centers.forEach((c, i) => { const d = Math.abs(c - x.x); if (d < dist) [best, dist] = [i, d]; });
  return dist <= 20 ? best : null;
}

function readFilter(items: PdfText[], question: RegExp): boolean | null {
  const q = items.find((t) => question.test(t.str));
  if (!q) return null;
  const opts = items.filter((t) => t.page === q.page && (t.str === "Sí" || t.str === "No") && q.y - t.y >= -4 && q.y - t.y < 30);
  for (const o of opts) {
    if (items.some((t) => t.page === o.page && t.str === "X" && near(t.y, o.y) && t.x > o.x && t.x - o.x < 120)) return o.str === "Sí";
  }
  return null;
}

export function parseG3(items: PdfText[]): PdfG3 {
  items = [...items].sort(byReading);
  const warnings: string[] = [];
  const rawDemographics = readDemographics(items);

  const answersStart = items.find((t) => /respuestas por categor/i.test(t.str));
  const isQuestionArea = (t: PdfText) => !answersStart || byReading(t, answersStart) < 0;

  // Renglones numerados: "12 Mi trabajo exige …" (+ continuación sangrada)
  const rows = items.filter((t) => isQuestionArea(t) && t.x < 95 && /^\d{1,2}\s+\S/.test(t.str));
  const itemRow: Record<number, PdfText> = {};
  const itemText: Record<number, string> = {};
  for (const r of rows) {
    const n = Number(r.str.match(/^\d+/)![0]);
    if (n < 1 || n > 72 || itemRow[n]) continue;
    itemRow[n] = r;
    const cont = items.filter((t) => t.page === r.page && t.x > r.x + 5 && t.x < 110 && t.y < r.y && r.y - t.y <= 12);
    itemText[n] = norm([r.str.replace(/^\d+\s+/, ""), ...cont.map((t) => t.str)].join(" "));
  }
  for (let n = 1; n <= 72; n++) if (!itemRow[n]) warnings.push(`No se encontró el reactivo ${n}`);

  const items72: Record<number, number | null> = {};
  for (let n = 1; n <= 72; n++) items72[n] = null;
  for (const x of items.filter((t) => t.str === "X" && isQuestionArea(t))) {
    const entry = Object.entries(itemRow).find(([, r]) => r.page === x.page && near(r.y, x.y));
    if (!entry) continue; // X de los filtros Sí/No
    const n = Number(entry[0]);
    const col = answerColumn(items, x);
    if (col === null) { warnings.push(`Reactivo ${n}: X fuera de columna (x=${x.x})`); continue; }
    if (items72[n] !== null && items72[n] !== col) warnings.push(`Reactivo ${n}: más de una X`);
    items72[n] = col;
  }

  // Verificación cruzada contra el listado textual "Respuestas por Categoría"
  const mismatches: number[] = [];
  if (answersStart) {
    const textToItem = new Map(Object.entries(itemText).map(([n, t]) => [t, Number(n)]));
    const listed = items.filter((t) => byReading(t, answersStart) > 0 && ANSWERS.includes(t.str as (typeof ANSWERS)[number]));
    for (const a of listed) {
      const q = items.find((t) => t.page === a.page && near(t.y, a.y, 1.5) && t.x < 100);
      const n = q && textToItem.get(norm(q.str));
      if (!n) continue;
      if (items72[n] !== ANSWERS.indexOf(a.str as (typeof ANSWERS)[number])) mismatches.push(n);
    }
  }

  return {
    demographics: mapDemographics(rawDemographics),
    rawDemographics,
    items: items72,
    servesClients: readFilter(items, /debo brindar servicio a clientes/i),
    isBoss: readFilter(items, /soy jefe de otros trabajadores/i),
    reported: readReported(items),
    mismatches,
    warnings,
  };
}

// ---------------------------------------------------------------- Guía I

export function parseG1(items: PdfText[]): PdfG1 {
  items = [...items].sort(byReading);
  const warnings: string[] = [];
  const yes = items.find((t) => t.str === "Sí");
  const no = items.find((t) => t.str === "No" && yes && t.page === yes.page && near(t.y, yes.y));
  const yesX = (yes?.x ?? 491) + 3, noX = (no?.x ?? 519) + 3;

  // Renglón de cada pregunta; la primera ("Accidente…") lleva su X en el renglón de la introducción "¿Ha presenciado…"
  const anchors = G1_KEYS.map((re, i) => {
    const intro = i === 0 ? items.find((t) => /ha presenciado o sufrido/i.test(t.str)) : undefined;
    return intro ?? items.find((t) => re.test(t.str));
  });
  anchors.forEach((a, i) => !a && warnings.push(`No se encontró la pregunta ${i + 1} de la Guía I`));

  const g1 = anchors.map((a) => {
    if (!a) return null;
    const x = items.find((t) => t.str === "X" && t.page === a.page && near(t.y, a.y));
    if (!x) return null;
    return Math.abs(x.x - yesX) < Math.abs(x.x - noX);
  });

  const label = items.find((t) => /^resultado:?$/i.test(t.str));
  const result = label ? items.find((t) => t.page === label.page && near(t.y, label.y, 1.5) && t.x > label.x)?.str ?? null : null;
  return {
    demographics: mapDemographics(readDemographics(items)),
    g1,
    reportedResult: result,
    reportedRequiresEvaluation: result ? !/^no requiere/i.test(result) : null,
    warnings,
  };
}

/** Diferencias entre la calificación impresa en el PDF y la del motor propio. */
export function compareReported(reported: PdfReported, s: ScoreResult) {
  const diffs: string[] = [];
  if (reported.final !== s.final) diffs.push(`Total: PDF ${reported.final} vs ${s.final}`);
  if (reported.finalLevel && reported.finalLevel !== s.finalLevel) diffs.push(`Nivel: PDF ${reported.finalLevel} vs ${s.finalLevel}`);
  for (const [c, v] of Object.entries(reported.categories)) if (v !== s.categories[c]) diffs.push(`${c}: PDF ${v} vs ${s.categories[c]}`);
  for (const [d, v] of Object.entries(reported.domains)) if (v !== s.domains[d]) diffs.push(`${d}: PDF ${v} vs ${s.domains[d]}`);
  /** Dominios que la plataforma de origen no imprimió. */
  const missing = Object.keys(s.domains).filter((d) => !(d in reported.domains));
  return { diffs, missing };
}

/** Reactivos sin "X" que sí debían contestarse (los condicionados se omiten cuando el filtro es "No"). */
export function blankItems(g3: PdfG3): number[] {
  const skip = new Set([...(g3.servesClients === false ? GUIA_III.clientItems : []), ...(g3.isBoss === false ? GUIA_III.bossItems : [])]);
  return Object.entries(g3.items).filter(([n, v]) => v === null && !skip.has(Number(n))).map(([n]) => Number(n));
}

/** README.md de cada carpeta: "…resultados del lote 2025-00052-00002, evaluado al 2025-12-02 13:19:01." */
export function parseBatchReadme(text: string): { batch: string; group: string; evaluatedAt: Date | null } | null {
  const m = text.match(/lote\s+((\d{4}-\d+)-\d+)(?:,\s*evaluado al\s+(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}):?(\d{2})?)?)?/i);
  if (!m) return null;
  const at = m[3] ? new Date(Number(m[3]), Number(m[4]) - 1, Number(m[5]), Number(m[6] ?? 12), Number(m[7] ?? 0), Number(m[8] ?? 0)) : null;
  // Las carpetas de Guía III y Guía I de una misma aplicación comparten el lote sin el último segmento
  return { batch: m[1], group: m[2], evaluatedAt: at };
}

/** Junta la Guía III y la Guía I del mismo folio en una respuesta importable. */
export function toNormalized(g3: PdfG3, g1: PdfG1 | null, submittedAt: Date | null = null): NormalizedResponse {
  return {
    submittedAt,
    demographics: g3.demographics,
    physical: {},
    items: g3.items,
    servesClients: g3.servesClients,
    isBoss: g3.isBoss,
    g1: g1?.g1 ?? Array(20).fill(null),
    contactName: null,
    comment: null,
    identity: null,
  };
}

// ---------------------------------------------------------------- lectura del archivo

export async function extractPdfText(data: Uint8Array): Promise<PdfText[]> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(data);
  const out: PdfText[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    for (const it of content.items as { str?: string; transform?: number[] }[]) {
      const str = it.str?.trim();
      if (str && it.transform) out.push({ page: p, x: it.transform[4], y: it.transform[5], str });
    }
  }
  return out;
}
