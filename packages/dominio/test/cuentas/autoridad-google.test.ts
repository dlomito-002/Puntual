import { describe, expect, it } from "vitest";
import { googleEsAutoridadDelCorreo } from "../../src/index.js";

describe("Autoridad de Google sobre un correo (RNF-08)", () => {
  it.each([
    ["una cuenta de Gmail", "ana@gmail.com", true, undefined, true],
    ["una cuenta de Workspace", "ana@empresa.test", true, "empresa.test", true],
    ["un correo externo usado en Google", "ana@empresa.test", true, undefined, false],
    ["un Gmail sin verificar", "ana@gmail.com", false, undefined, false],
    ["Workspace sin verificar", "ana@empresa.test", false, "empresa.test", false],
    ["un dominio que imita a Gmail", "ana@gmail.com.test", true, undefined, false],
    ["otro dominio que termina en gmail.com", "ana@nogmail.com", true, undefined, false],
    ["hd vacío", "ana@empresa.test", true, "", false],
  ])("RNF-08: %s", (_caso, email, verificado, dominioOrganizacion, esperado) => {
    expect(googleEsAutoridadDelCorreo({ email, verificado, dominioOrganizacion })).toBe(esperado);
  });
});
