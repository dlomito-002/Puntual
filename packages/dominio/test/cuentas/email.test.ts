import { describe, expect, it } from "vitest";
import { normalizarEmail } from "../../src/cuentas/email.js";

describe("C3/A1: normalización del correo", () => {
  it("pasa a minúsculas y quita espacios al inicio y al final", () => {
    expect(normalizarEmail("  Ana.Perez@Ejemplo.COM ")).toEqual({ ok: true, email: "ana.perez@ejemplo.com" });
  });

  it("normaliza Unicode a NFC (la misma letra compuesta o descompuesta da el mismo correo)", () => {
    const descompuesta = "jose\u0301@ejemplo.com";
    const compuesta = "jos\u00e9@ejemplo.com";
    expect(normalizarEmail(descompuesta)).toEqual(normalizarEmail(compuesta));
    expect(normalizarEmail(descompuesta)).toEqual({ ok: true, email: compuesta });
  });

  it.each([
    ["salto de línea", "ana@ejemplo.com\n"],
    ["tabulador interno", "ana\t@ejemplo.com"],
    ["carácter nulo", "ana\u0000@ejemplo.com"],
    ["DEL", "ana\u007f@ejemplo.com"],
    ["control C1", "ana\u0085@ejemplo.com"],
    ["marca de dirección invisible", "ana\u202e@ejemplo.com"],
  ])("rechaza caracteres de control (%s)", (_caso, valor) => {
    expect(normalizarEmail(valor)).toEqual({ ok: false, motivo: "caracteres_invalidos" });
  });

  it.each([
    "",
    "   ",
    "sin-arroba",
    "@ejemplo.com",
    "ana@",
    "ana@@ejemplo.com",
    "ana @ejemplo.com",
    "ana@ejemplo",
    "ana@.com",
  ])("rechaza un formato inválido: %j", (valor) => {
    expect(normalizarEmail(valor)).toEqual({ ok: false, motivo: "formato_invalido" });
  });

  it("acepta 254 caracteres y rechaza 255", () => {
    expect(normalizarEmail(`${"a".repeat(64)}@${"b".repeat(185)}.com`).ok).toBe(true);
    const largo = `${"a".repeat(64)}@${"b".repeat(186)}.com`;
    expect(largo.length).toBeGreaterThan(254);
    expect(normalizarEmail(largo)).toEqual({ ok: false, motivo: "formato_invalido" });
  });
});
