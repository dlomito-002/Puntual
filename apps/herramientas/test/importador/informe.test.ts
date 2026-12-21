import { describe, expect, it } from "vitest";
import { informe } from "../../src/importador/informe.js";
import type { Paso } from "../../src/importador/plan.js";

const EMPRESA = { id: "e", codigo: "JV", nombre: "Jardines del Valle", activa: true };
const crear = (codigo: string, nombre: string, padre: string | null = null): Paso => ({ tipo: "crear", linea: 2, codigo, nombre, padre });
const cambiar = (codigo: string, nombre: [string, string] | null, padre: [string | null, string | null] | null): Paso => ({
  tipo: "cambiar",
  linea: 2,
  id: `id-${codigo}`,
  codigo,
  nombre: nombre && { antes: nombre[0], despues: nombre[1] },
  padre: padre && { antes: padre[0], despues: padre[1] },
});

describe("Importador de CECO: informe para el operador", () => {
  it("cuenta lo que crea, cambia y deja, en el orden en que se hace, y que una simulación no guarda nada", () => {
    const pasos = [
      crear("R", "Raíz"),
      crear("N", "Norte", "R"),
      cambiar("S", ["sur", "Sur"], null),
      cambiar("M", null, ["R", null]),
      cambiar("X", ["X", "Equis"], [null, "R"]),
    ];
    const ausentes = [{ id: "v", codigo: "V", nombre: "Viejo", padre: "R" }];
    expect(informe({ ok: true, empresa: EMPRESA, aplicado: false, plan: { pasos, sinCambios: 2, ausentes } })).toEqual([
      "Empresa: Jardines del Valle (JV)",
      "Crea 2 centros:",
      "  + R «Raíz», como raíz",
      "  + N «Norte», bajo R",
      "Cambia 3 centros:",
      "  ~ S: «sur» → «Sur»",
      "  ~ M: pasa de R a la raíz",
      "  ~ X: «X» → «Equis»; pasa de la raíz a R",
      "Sin cambios: 2.",
      "No vienen en el archivo y se quedan como están: 1 centro.",
      "  · V «Viejo»",
      "Simulación: no se ha guardado nada. Para guardarlo, repite con --aplicar.",
    ]);
  });

  it("dice si la empresa está desactivada, usa el singular y confirma lo guardado", () => {
    const empresa = { ...EMPRESA, activa: false };
    expect(informe({ ok: true, empresa, aplicado: true, plan: { pasos: [crear("R", "Raíz")], sinCambios: 0, ausentes: [] } })).toEqual([
      "Empresa: Jardines del Valle (JV), desactivada",
      "Crea 1 centro:",
      "  + R «Raíz», como raíz",
      "Guardado.",
    ]);
  });

  it("si el archivo ya coincide con la empresa, lo dice sin pedir que se aplique", () => {
    const vacio = (sinCambios: number) => informe({ ok: true, empresa: EMPRESA, aplicado: false, plan: { pasos: [], sinCambios, ausentes: [] } });
    expect(vacio(3)).toEqual(["Empresa: Jardines del Valle (JV)", "Nada que cambiar: los 3 centros del archivo ya están así."]);
    expect(vacio(1)).toEqual(["Empresa: Jardines del Valle (JV)", "Nada que cambiar: el centro del archivo ya está así."]);
  });
});
