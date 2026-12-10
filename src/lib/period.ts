const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Mes y año de una aplicación ("Lote 1 · sep 2026" → { m: 8, y: 2026 }); null si no trae mes. */
function monthOf(app: string) {
  const t = /([a-z]{3})\w*\.? (\d{4})$/i.exec(app.split(" · ").at(-1) ?? "");
  const m = t ? SHORT.indexOf(t[1].toLowerCase()) : -1;
  return t && m >= 0 ? { m, y: Number(t[2]) } : null;
}

/**
 * Nombre de la evaluación para el periodo filtrado por "Aplicación": cambia el mes y año del nombre
 * ("Evaluación general noviembre 2026" + aplicaciones de septiembre → "Evaluación general septiembre 2026").
 * Si no hay filtro de aplicación, o alguna no trae mes, deja el nombre tal cual.
 */
export function periodName(name: string, apps: string[] | undefined) {
  const ms = (apps ?? []).map(monthOf);
  if (!ms.length || ms.some((x) => !x)) return name;
  const uniq = [...new Map(ms.map((x) => [x!.y * 12 + x!.m, x!])).values()].sort((a, b) => a.y * 12 + a.m - (b.y * 12 + b.m));
  const years = [...new Set(uniq.map((x) => x.y))];
  const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}` : xs[0]);
  const period = years.length === 1 ? `${join(uniq.map((x) => MONTHS[x.m]))} ${years[0]}` : join(uniq.map((x) => `${MONTHS[x.m]} ${x.y}`));
  const re = new RegExp(String.raw`\s+(${MONTHS.join("|")})(\s+(de|del))?\s+\d{4}\s*$`, "i");
  return re.test(name) ? name.replace(re, ` ${period}`) : `${name} · ${period}`;
}
