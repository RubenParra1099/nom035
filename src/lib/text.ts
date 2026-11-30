/** Minúsculas y sin acentos: "perez" encuentra a "Pérez" y "torreon" a "Torreón". */
export const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Palabras de la búsqueda, ya normalizadas. */
export const searchTerms = (q: string) => norm(q).split(/\s+/).filter(Boolean);

/** Cada palabra buscada debe aparecer en alguno de los campos, en cualquier orden. Sin búsqueda, todo coincide. */
export function textMatch(q: string, ...fields: (string | null | undefined)[]) {
  const terms = searchTerms(q);
  if (!terms.length) return true;
  const hay = norm(fields.filter(Boolean).join(" "));
  return terms.every((t) => hay.includes(t));
}
