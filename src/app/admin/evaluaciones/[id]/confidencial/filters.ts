import { applicationOf } from "@/lib/results";

/** Filtros compartidos por Seguimiento confidencial y la impresión masiva de fichas. */
export type SheetFilters = { centro: string; desde: string; hasta: string; app: string; req: string; nombre: string };

export type FilterParams = { centro?: string; desde?: string; hasta?: string; app?: string; req?: string; nombre?: string };
type FilterIdentity = { workCenter: string; fullName: string; area: string; position: string };
type FilterResponse = { submittedAt: Date; source: "EN_LINEA" | "IMPORTACION"; batch: string | null; atsRequires: boolean };

const isDay = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function readFilters(sp: FilterParams): SheetFilters {
  return {
    centro: sp.centro ?? "", desde: isDay(sp.desde) ? sp.desde! : "", hasta: isDay(sp.hasta) ? sp.hasta! : "",
    // Aplicación tal como la muestra la página de la evaluación ("Lote … (PDF) · dic 2025")
    app: (sp.app ?? "").slice(0, 200), req: sp.req === "1" ? "1" : "", nombre: (sp.nombre ?? "").trim().slice(0, 100),
  };
}

export const isFiltered = (f: SheetFilters) => Object.values(f).some(Boolean);

/** Día de respuesta en hora de México (YYYY-MM-DD), para comparar con los campos de fecha. */
const dayOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

/** Minúsculas y sin acentos: "perez" encuentra a "Pérez". */
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** `name`: nombre dejado al pedir atención, para quien no tiene ficha de identificación. */
export function matches(f: SheetFilters, i: FilterIdentity | null, r: FilterResponse, name?: string | null) {
  if (f.centro && i?.workCenter !== f.centro) return false;
  if (f.nombre) {
    const hay = norm([i?.fullName, i?.area, i?.position, name].filter(Boolean).join(" "));
    if (!norm(f.nombre).split(/\s+/).every((t) => hay.includes(t))) return false;
  }
  if (f.req && !r.atsRequires) return false;
  if (f.app && applicationOf(r) !== f.app) return false;
  if (!f.desde && !f.hasta) return true;
  const day = dayOf(r.submittedAt);
  return (!f.desde || day >= f.desde) && (!f.hasta || day <= f.hasta);
}

export function filterQuery(f: SheetFilters) {
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  return q ? `?${q}` : "";
}

export function filterLabel(f: SheetFilters) {
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const range = f.desde && f.hasta ? `${fmt(f.desde)} – ${fmt(f.hasta)}` : f.desde ? `desde ${fmt(f.desde)}` : f.hasta ? `hasta ${fmt(f.hasta)}` : "";
  return [f.nombre && `“${f.nombre}”`, f.centro, f.app, range, f.req ? "requieren valoración" : ""].filter(Boolean).join(" · ");
}
