import { describe, expect, it } from "vitest";
import { iniciosDePeriodo, minutosPorPeriodo } from "../../src/jornadas/horas-por-periodo.js";

const GUATEMALA = "America/Guatemala"; // UTC−6 todo el año
const f = (iso: string): Date => new Date(iso);
const tramo = (entrada: string, salida: string) => ({ entradaEn: f(entrada), salidaEn: f(salida) });

describe("RN-33: comienzo de hoy, la semana y el mes en la zona de la empresa", () => {
  it.each([
    ["un jueves", "2026-12-17T18:00:00Z", GUATEMALA, ["2026-12-17T06:00:00Z", "2026-12-14T06:00:00Z", "2026-12-01T06:00:00Z"]],
    ["un lunes: la semana empieza hoy", "2026-12-14T18:00:00Z", GUATEMALA, ["2026-12-14T06:00:00Z", "2026-12-14T06:00:00Z", "2026-12-01T06:00:00Z"]],
    ["un domingo: la semana empezó hace seis días", "2026-12-20T18:00:00Z", GUATEMALA, ["2026-12-20T06:00:00Z", "2026-12-14T06:00:00Z", "2026-12-01T06:00:00Z"]],
    ["de noche, cuando en UTC ya es mañana", "2026-12-18T05:59:59Z", GUATEMALA, ["2026-12-17T06:00:00Z", "2026-12-14T06:00:00Z", "2026-12-01T06:00:00Z"]],
    ["en la medianoche exacta", "2026-12-18T06:00:00Z", GUATEMALA, ["2026-12-18T06:00:00Z", "2026-12-14T06:00:00Z", "2026-12-01T06:00:00Z"]],
    ["una semana que empezó el año pasado", "2026-01-01T18:00:00Z", GUATEMALA, ["2026-01-01T06:00:00Z", "2025-12-29T06:00:00Z", "2026-01-01T06:00:00Z"]],
    ["al este de UTC", "2026-12-17T18:00:00Z", "Asia/Tokyo", ["2026-12-17T15:00:00Z", "2026-12-13T15:00:00Z", "2026-11-30T15:00:00Z"]],
    ["con cambio de hora en el mes", "2026-03-30T10:00:00Z", "Europe/Madrid", ["2026-03-29T22:00:00Z", "2026-03-29T22:00:00Z", "2026-02-28T23:00:00Z"]],
  ])("%s", (_caso, ahora, zona, [hoy, semana, mes]) => {
    expect(iniciosDePeriodo(f(ahora), zona)).toEqual({ hoy: f(hoy as string), semana: f(semana as string), mes: f(mes as string) });
  });

  it("RNF-15: si el cambio de hora se salta la medianoche, el día empieza en su primer instante", () => {
    // Chile, 6 de septiembre de 2026: de las 23:59:59 se pasa a la 01:00.
    expect(iniciosDePeriodo(f("2026-09-06T15:00:00Z"), "America/Santiago").hoy).toEqual(f("2026-09-06T04:00:00Z"));
  });

  it("RNF-15: si la medianoche se repite, el día empieza en la primera", () => {
    // Cuba, 1 de noviembre de 2026: a la 01:00 se vuelve a las 00:00.
    expect(iniciosDePeriodo(f("2026-11-01T15:00:00Z"), "America/Havana").hoy).toEqual(f("2026-11-01T04:00:00Z"));
  });

  it("RNF-15: si se repite la última hora del día, el siguiente empieza tras la segunda", () => {
    // Chile, 4 de abril de 2026: a las 24:00 se vuelve a las 23:00.
    expect(iniciosDePeriodo(f("2026-04-05T15:00:00Z"), "America/Santiago").hoy).toEqual(f("2026-04-05T04:00:00Z"));
  });
});

describe("B1 / RN-33: minutos trabajados por periodo", () => {
  const ahora = f("2026-12-17T23:00:00Z"); // jueves, 17:00 en Guatemala

  it("sin jornadas, todo es cero", () => {
    expect(minutosPorPeriodo([], ahora, GUATEMALA)).toEqual({ hoy: 0, semana: 0, mes: 0 });
  });

  it("suma cada jornada en los periodos que le tocan", () => {
    const jornadas = [
      tramo("2026-12-17T14:00:00Z", "2026-12-17T18:30:00Z"), // hoy: 4 h 30 min
      tramo("2026-12-15T14:00:00Z", "2026-12-15T22:00:00Z"), // martes: 8 h
      tramo("2026-12-03T14:00:00Z", "2026-12-03T15:00:00Z"), // semana anterior: 1 h
      tramo("2026-11-20T14:00:00Z", "2026-11-20T22:00:00Z"), // mes anterior
    ];
    expect(minutosPorPeriodo(jornadas, ahora, GUATEMALA)).toEqual({ hoy: 270, semana: 750, mes: 810 });
  });

  it("reparte entre los dos días un turno que cruza la medianoche local", () => {
    // Del miércoles a las 22:00 al jueves a las 06:00.
    const nocturno = tramo("2026-12-17T04:00:00Z", "2026-12-17T12:00:00Z");
    expect(minutosPorPeriodo([nocturno], ahora, GUATEMALA)).toEqual({ hoy: 360, semana: 480, mes: 480 });
  });

  it("RN-16: de una jornada olvidada durante semanas cuenta solo lo que cae en cada periodo", () => {
    const olvidada = tramo("2026-11-01T06:00:00Z", "2026-12-17T07:00:00Z");
    expect(minutosPorPeriodo([olvidada], ahora, GUATEMALA)).toEqual({ hoy: 60, semana: 73 * 60, mes: (16 * 24 + 1) * 60 });
  });

  it("la semana cuenta también los días del mes anterior", () => {
    const enero = f("2026-01-01T18:00:00Z");
    const diciembre = tramo("2025-12-30T14:00:00Z", "2025-12-30T16:00:00Z");
    expect(minutosPorPeriodo([diciembre], enero, GUATEMALA)).toEqual({ hoy: 0, semana: 120, mes: 0 });
  });

  it("suma primero y trunca después: no pierde los segundos de cada jornada", () => {
    const corta = tramo("2026-12-17T14:00:00Z", "2026-12-17T14:00:40Z");
    expect(minutosPorPeriodo([corta, corta], ahora, GUATEMALA).hoy).toBe(1);
  });

  it("no cuenta tiempo futuro", () => {
    expect(minutosPorPeriodo([tramo("2026-12-17T22:00:00Z", "2026-12-18T02:00:00Z")], ahora, GUATEMALA).hoy).toBe(60);
  });

  it("RNF-15: un día de 23 horas tiene 23 horas", () => {
    const dia = tramo("2026-03-28T23:00:00Z", "2026-03-29T22:00:00Z");
    expect(minutosPorPeriodo([dia], f("2026-03-29T22:00:00Z"), "Europe/Madrid")).toMatchObject({ hoy: 0, semana: 0, mes: 23 * 60 });
    expect(minutosPorPeriodo([dia], f("2026-03-29T21:59:59.999Z"), "Europe/Madrid").hoy).toBe(23 * 60 - 1);
  });
});
