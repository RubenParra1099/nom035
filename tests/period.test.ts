import { describe, expect, it } from "vitest";
import { periodName } from "../src/lib/period";

describe("periodName", () => {
  const ev = "Evaluación general noviembre 2026";
  it("cambia el mes del nombre por el de la aplicación filtrada", () => {
    expect(periodName(ev, ["Aplicación · sep 2026"])).toBe("Evaluación general septiembre 2026");
    expect(periodName(ev, ["En línea · dic 2026", "Lote 1 (PDF) · dic 2026"])).toBe("Evaluación general diciembre 2026");
  });
  it("junta varios meses en orden", () => {
    expect(periodName(ev, ["A · oct 2026", "A · sep 2026"])).toBe("Evaluación general septiembre y octubre 2026");
    expect(periodName(ev, ["A · dic 2025", "A · ene 2026"])).toBe("Evaluación general diciembre 2025 y enero 2026");
  });
  it("sin filtro deja el nombre; si el nombre no trae mes, lo agrega", () => {
    expect(periodName(ev, [])).toBe(ev);
    expect(periodName(ev, undefined)).toBe(ev);
    expect(periodName("Evaluación 2026", ["A · oct 2026"])).toBe("Evaluación 2026 · octubre 2026");
    expect(periodName("Evaluación general noviembre de 2026", ["A · oct 2026"])).toBe("Evaluación general octubre 2026");
  });
});
