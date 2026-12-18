import { describe, expect, it } from "vitest";
import { desplazamientoMetros, distanciaMetros } from "../../src/index.js";

const CENTRO = { latitud: 14.6349, longitud: -90.5069 };

describe("RN-13: distancia para orientar a la persona antes de marcar", () => {
  // Valores de ST_DistanceSphere, la función con la que decide el servidor.
  it.each([
    ["111 m al norte", CENTRO, { latitud: 14.6359, longitud: -90.5069 }, 111.19507973],
    ["en diagonal", CENTRO, { latitud: 14.634, longitud: -90.5055 }, 180.83780235],
    ["cruzando el antimeridiano", { latitud: 0, longitud: 179.9995 }, { latitud: 0, longitud: -179.9995 }, 111.19507973],
    ["muy lejos", { latitud: 14.6, longitud: -90.5 }, { latitud: 40.4, longitud: -3.7 }, 8695372.96683016],
  ])("coincide con la base de datos: %s", (_caso, a, b, metros) => {
    expect(distanciaMetros(a, b)).toBeCloseTo(metros, 2);
  });

  it("es cero en el mismo punto", () => {
    expect(distanciaMetros(CENTRO, CENTRO)).toBe(0);
  });
});

describe("Posición respecto al parque, para dibujarla", () => {
  it("norte y este son positivos", () => {
    const { este, norte } = desplazamientoMetros(CENTRO, { latitud: 14.6359, longitud: -90.5059 });
    expect(norte).toBeCloseTo(111.2, 1);
    expect(este).toBeCloseTo(107.59, 1);
  });

  it("cerca del parque mide lo mismo que la distancia", () => {
    const punto = { latitud: 14.634, longitud: -90.5055 };
    const { este, norte } = desplazamientoMetros(CENTRO, punto);
    expect(Math.hypot(este, norte)).toBeCloseTo(distanciaMetros(CENTRO, punto), 1);
  });

  it("cruza el antimeridiano por el lado corto", () => {
    const { este } = desplazamientoMetros({ latitud: 0, longitud: 179.9995 }, { latitud: 0, longitud: -179.9995 });
    expect(este).toBeCloseTo(111.2, 1);
  });
});
