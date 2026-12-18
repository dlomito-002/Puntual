import { describe, expect, it } from "vitest";
import { ordenarArbol } from "../../src/index.js";

const centro = (id: string, padreId: string | null) => ({ id, padreId });
const resumen = (centros: readonly { id: string; padreId: string | null }[]) =>
  ordenarArbol(centros).map(({ id, nivel }) => `${nivel}${id}`);

describe("C3: centros en orden de árbol, para los selectores", () => {
  it("pone cada centro tras su padre, con su nivel, y respeta el orden entre hermanos", () => {
    const centros = [centro("raiz", null), centro("a", "raiz"), centro("b", "raiz"), centro("b1", "b"), centro("a1", "a")];
    expect(resumen(centros)).toEqual(["0raiz", "1a", "2a1", "1b", "2b1"]);
  });

  it("la raíz del alcance de un admin cuenta como nivel 0 aunque tenga un padre que no ve", () => {
    expect(resumen([centro("rama", "invisible"), centro("hoja", "rama")])).toEqual(["0rama", "1hoja"]);
  });

  it("conserva los datos del centro y admite una lista vacía", () => {
    expect(ordenarArbol([{ ...centro("x", null), nombre: "Norte" }])).toEqual([
      { id: "x", padreId: null, nombre: "Norte", nivel: 0 },
    ]);
    expect(ordenarArbol([])).toEqual([]);
  });
});
