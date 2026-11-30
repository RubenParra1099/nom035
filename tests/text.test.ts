import { describe, expect, it } from "vitest";
import { textMatch } from "../src/lib/text";

describe("textMatch", () => {
  it("ignora mayúsculas y acentos", () => {
    expect(textMatch("perez", "Juan Pérez")).toBe(true);
    expect(textMatch("TORREON", "Municipio de Torreón")).toBe(true);
    expect(textMatch("muñoz", "Ana Munoz")).toBe(true);
  });
  it("exige todas las palabras, en cualquier orden y en cualquier campo", () => {
    expect(textMatch("contabilidad juan", "Juan Pérez", "Contabilidad")).toBe(true);
    expect(textMatch("juan sistemas", "Juan Pérez", "Contabilidad")).toBe(false);
  });
  it("sin búsqueda todo coincide e ignora campos vacíos", () => {
    expect(textMatch("  ", null)).toBe(true);
    expect(textMatch("x", null, undefined)).toBe(false);
  });
});
