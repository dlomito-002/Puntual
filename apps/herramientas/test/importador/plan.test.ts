import { describe, expect, it } from "vitest";
import type { FilaCentro } from "../../src/importador/csv.js";
import { type CentroExistente, PROFUNDIDAD_MAXIMA, planificar } from "../../src/importador/plan.js";

const fila = (linea: number, codigo: string, nombre: string, padre: string | null = null): FilaCentro => ({ linea, codigo, nombre, padre });
const existente = (codigo: string, nombre: string, padre: string | null = null): CentroExistente => ({
  id: `id-${codigo}`,
  codigo,
  nombre,
  padre,
});
const plan = (filas: FilaCentro[], existentes: CentroExistente[] = []) => {
  const resultado = planificar(filas, existentes);
  if (!resultado.ok) {
    throw new Error(resultado.errores.join("\n"));
  }
  return resultado.plan;
};
const errores = (filas: FilaCentro[], existentes: CentroExistente[] = []) => {
  const resultado = planificar(filas, existentes);
  return resultado.ok ? [] : resultado.errores;
};
/** Una cadena de centros C1 → C2 → …, cada uno hijo del anterior. */
const cadena = (largo: number) => Array.from({ length: largo }, (_, i) => existente(`C${i + 1}`, `Centro ${i + 1}`, i === 0 ? null : `C${i}`));

describe("Importador de CECO: plan de la carga", () => {
  it("crea lo nuevo con cada padre antes que sus hijos, aunque el archivo venga al revés", () => {
    expect(plan([fila(2, "N1", "Norte 1", "N"), fila(3, "N", "Norte", "R"), fila(4, "R", "Raíz")])).toEqual({
      pasos: [
        { tipo: "crear", linea: 4, codigo: "R", nombre: "Raíz", padre: null },
        { tipo: "crear", linea: 3, codigo: "N", nombre: "Norte", padre: "R" },
        { tipo: "crear", linea: 2, codigo: "N1", nombre: "Norte 1", padre: "N" },
      ],
      sinCambios: 0,
      ausentes: [],
    });
  });

  it("es idempotente: lo que ya está igual no cambia, y los códigos no distinguen mayúsculas", () => {
    const existentes = [existente("R", "Raíz"), existente("N", "Norte", "R")];
    expect(plan([fila(2, "r", "Raíz"), fila(3, "n", "Norte", "r")], existentes)).toEqual({ pasos: [], sinCambios: 2, ausentes: [] });
  });

  it("un código que ya existe toma el nombre y el padre del archivo, y un nuevo puede colgar de uno existente", () => {
    const existentes = [existente("R", "Raíz"), existente("S", "Sur"), existente("N", "Norte", "R"), existente("E", "este", "R")];
    expect(
      plan([fila(2, "R", "Raíz"), fila(3, "S", "Sur"), fila(4, "N", "Norte nuevo", "s"), fila(5, "E", "Este", "R"), fila(6, "N2", "Norte 2", "n")], existentes),
    ).toEqual({
      pasos: [
        { tipo: "cambiar", linea: 4, id: "id-N", codigo: "N", nombre: { antes: "Norte", despues: "Norte nuevo" }, padre: { antes: "R", despues: "S" } },
        { tipo: "cambiar", linea: 5, id: "id-E", codigo: "E", nombre: { antes: "este", despues: "Este" }, padre: null },
        { tipo: "crear", linea: 6, codigo: "N2", nombre: "Norte 2", padre: "N" },
      ],
      sinCambios: 2,
      ausentes: [],
    });
  });

  it("un centro que pasa a ser raíz cambia de padre", () => {
    expect(plan([fila(2, "N", "Norte")], [existente("R", "Raíz"), existente("N", "Norte", "R")]).pasos).toEqual([
      { tipo: "cambiar", linea: 2, id: "id-N", codigo: "N", nombre: null, padre: { antes: "R", despues: null } },
    ]);
  });

  it("los centros que no vienen en el archivo se quedan como están, y se informan", () => {
    const viejo = existente("V", "Viejo", "R");
    expect(plan([fila(2, "R", "Raíz")], [existente("R", "Raíz"), viejo])).toEqual({ pasos: [], sinCambios: 1, ausentes: [viejo] });
  });

  it("RN-02: ordena los movimientos para no pasar por un ciclo, como al intercambiar padre e hijo", () => {
    const existentes = [existente("A", "A"), existente("B", "B", "A")];
    expect(plan([fila(2, "A", "A", "B"), fila(3, "B", "B")], existentes).pasos.map((paso) => paso.codigo)).toEqual(["B", "A"]);
  });

  it("RN-02: rechaza un centro que es su propio padre, un padre que no existe y los ciclos, también con centros que no vienen", () => {
    expect(errores([fila(2, "A", "A", "a")])).toEqual(["Línea 2: A no puede ser su propio padre (RN-02)."]);
    expect(errores([fila(2, "A", "A", "X")])).toEqual(["Línea 2: el padre X no está en el archivo ni en la empresa."]);
    expect(errores([fila(2, "A", "A", "B"), fila(3, "B", "B", "A")])).toEqual(["Hay un ciclo: A → B → A (RN-02)."]);
    expect(errores([fila(2, "A", "A", "C")], [existente("A", "A"), existente("B", "B", "A"), existente("C", "C", "B")])).toEqual([
      "Hay un ciclo: A → C → B → A (RN-02).",
    ]);
  });

  it("rechaza los códigos repetidos en el archivo, sin distinguir mayúsculas", () => {
    expect(errores([fila(2, "A", "A"), fila(3, "B", "B"), fila(4, "a", "Otra A")])).toEqual(["Líneas 2 y 4: el código A está repetido."]);
  });

  it(`RN-02: rechaza un árbol de más de ${PROFUNDIDAD_MAXIMA} niveles, también si lo alarga un centro que no viene en el archivo`, () => {
    const largo = Array.from({ length: PROFUNDIDAD_MAXIMA + 1 }, (_, i) => fila(i + 2, `C${i + 1}`, `Centro ${i + 1}`, i === 0 ? null : `C${i}`));
    expect(errores(largo)).toEqual([`Línea ${PROFUNDIDAD_MAXIMA + 2}: C33 quedaría en el nivel 33 y el máximo es ${PROFUNDIDAD_MAXIMA} (RN-02).`]);
    expect(plan(largo.slice(0, PROFUNDIDAD_MAXIMA)).pasos).toHaveLength(PROFUNDIDAD_MAXIMA);
    expect(errores([fila(2, "Z", "Zeta"), fila(3, "C1", "Centro 1", "Z")], cadena(PROFUNDIDAD_MAXIMA))).toEqual([
      `C32, que no viene en el archivo, quedaría en el nivel 33 y el máximo es ${PROFUNDIDAD_MAXIMA} (RN-02).`,
    ]);
  });
});
