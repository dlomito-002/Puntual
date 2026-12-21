import { describe, expect, it } from "vitest";
import { leerCoordenadas } from "../../src/index.js";

const GUATEMALA = { latitud: 14.634915, longitud: -90.506882 };

describe("C6: coordenadas pegadas tal como las copia un mapa", () => {
  it.each([
    ["como las copia Google Maps", "14.634915, -90.506882"],
    ["con espacios de más", "  14.634915 ,   -90.506882  "],
    ["sin espacio tras la coma", "14.634915,-90.506882"],
    ["separadas por un espacio", "14.634915 -90.506882"],
    ["separadas por punto y coma", "14.634915; -90.506882"],
    ["con un salto de línea", "14.634915\n-90.506882"],
  ])("las entiende %s", (_caso, texto) => {
    expect(leerCoordenadas(texto)).toEqual(GUATEMALA);
  });

  it("acepta números enteros y los extremos del rango", () => {
    expect(leerCoordenadas("-90, 180")).toEqual({ latitud: -90, longitud: 180 });
    expect(leerCoordenadas("90 -180")).toEqual({ latitud: 90, longitud: -180 });
    expect(leerCoordenadas("0.5,-0.25")).toEqual({ latitud: 0.5, longitud: -0.25 });
  });

  it.each([
    ["vacío", ""],
    ["un solo número", "14.634915"],
    ["tres números", "14.6, -90.5, 3"],
    ["texto", "Parque Central"],
    ["con letras", "14.634915N, 90.506882W"],
    ["la latitud fuera de rango", "90.000001, -90.5"],
    ["la longitud fuera de rango", "14.6, -180.5"],
    ["coma decimal", "14,634915, -90,506882"],
    ["coma decimal separada por punto y coma", "14,634915; -90,506882"],
    ["un número con coma decimal, que no son dos", "14,5"],
    ["dos separadores", "14.6,, -90.5"],
    ["un punto sin decimales", "14., -90."],
  ])("devuelve null con %s", (_caso, texto) => {
    expect(leerCoordenadas(texto)).toBeNull();
  });
});
