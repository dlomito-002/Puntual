import { describe, expect, it } from "vitest";
import { instanteDesdeLocal, instanteEscrito, localDesdeInstante, rangoValido } from "../../src/tiempo/hora-local.js";

const f = (iso: string): Date => new Date(iso);

describe("RN-33: la hora que se escribe es la de la empresa", () => {
  it.each([
    ["en invierno", "2026-12-14T18:00", "America/Guatemala", "2026-12-15T00:00:00Z"],
    ["con segundos", "2026-12-14T18:00:30", "America/Guatemala", "2026-12-15T00:00:30Z"],
    ["al este de UTC", "2026-12-14T01:30", "Asia/Tokyo", "2026-12-13T16:30:00Z"],
    ["con desfase de minutos", "2026-12-14T12:00", "Asia/Kolkata", "2026-12-14T06:30:00Z"],
    ["en horario de verano", "2026-07-01T12:00", "Europe/Madrid", "2026-07-01T10:00:00Z"],
    ["un 29 de febrero", "2028-02-29T08:00", "America/Guatemala", "2028-02-29T14:00:00Z"],
  ])("%s", (_caso, texto, zona, esperado) => {
    expect(instanteDesdeLocal(texto, zona)).toEqual(f(esperado));
  });

  it("RNF-15: una hora que se repite al cambiar el horario es la primera", () => {
    // Madrid, 25 de octubre de 2026: a las 03:00 se vuelve a las 02:00.
    expect(instanteDesdeLocal("2026-10-25T02:30", "Europe/Madrid")).toEqual(f("2026-10-25T00:30:00Z"));
  });

  it("RNF-15: una hora que no existe pasa a la que le corresponde tras el salto", () => {
    // Madrid, 29 de marzo de 2026: de las 02:00 se pasa a las 03:00. Las 02:30 son las 03:30.
    expect(instanteDesdeLocal("2026-03-29T02:30", "Europe/Madrid")).toEqual(f("2026-03-29T01:30:00Z"));
  });

  it.each(["", "ayer", "2026-12-14", "2026-13-01T10:00", "2026-02-30T10:00", "2026-12-14T24:00", "2026-12-14T10:60", "2026-12-14T18:00Z"])(
    "no acepta «%s»",
    (texto) => {
      expect(instanteDesdeLocal(texto, "America/Guatemala")).toBeNull();
    },
  );
});

describe("RN-33: un instante, como lo escribe un campo de fecha y hora", () => {
  it.each([
    ["en invierno", "2026-12-15T00:00:00Z", "America/Guatemala", "2026-12-14T18:00"],
    ["sin segundos ni milisegundos", "2026-12-15T00:00:59.999Z", "America/Guatemala", "2026-12-14T18:00"],
    ["al este de UTC", "2026-12-13T16:30:00Z", "Asia/Tokyo", "2026-12-14T01:30"],
    ["con desfase de minutos", "2026-12-14T06:30:00Z", "Asia/Kolkata", "2026-12-14T12:00"],
    ["en horario de verano", "2026-07-01T10:00:00Z", "Europe/Madrid", "2026-07-01T12:00"],
  ])("%s", (_caso, instante, zona, esperado) => {
    expect(localDesdeInstante(f(instante), zona)).toBe(esperado);
  });
});

describe("B3: rango de una solicitud de horas extras", () => {
  const inicio = f("2026-12-14T18:00:00Z");
  it.each([
    ["un minuto", "2026-12-14T18:01:00Z", true],
    ["24 horas justas", "2026-12-15T18:00:00Z", true],
    ["más de 24 horas", "2026-12-15T18:01:00Z", false],
    ["vacío", "2026-12-14T18:00:00Z", false],
    ["al revés", "2026-12-14T17:00:00Z", false],
  ])("%s", (_caso, fin, valido) => {
    expect(rangoValido(inicio, f(fin))).toBe(valido);
  });
});

describe("B4: una hora escrita que coincide con un marcaje", () => {
  const ZONA = "America/Guatemala";
  const marca = new Date("2026-12-14T14:00:42.500Z");

  it("es el marcaje, con sus segundos", () => {
    expect(instanteEscrito("2026-12-14T08:00", ZONA, [new Date("2026-12-14T15:00:00Z"), marca])).toEqual(marca);
  });

  it("si no coincide con ninguno, es la hora escrita", () => {
    expect(instanteEscrito("2026-12-14T08:01", ZONA, [marca])).toEqual(new Date("2026-12-14T14:01:00Z"));
    expect(instanteEscrito("2026-12-14T08:00", ZONA, [])).toEqual(new Date("2026-12-14T14:00:00Z"));
    expect(instanteEscrito("", ZONA, [marca])).toBeNull();
  });
});
