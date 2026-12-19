import { describe, expect, it } from "vitest";
import { diaSemana, esNocturno } from "../../src/horarios/horarios.js";

describe("RN-19: día de la semana en la zona de la empresa", () => {
  it.each([
    ["lunes", "2026-12-14T18:00:00Z", "America/Guatemala", 1],
    ["domingo", "2026-12-20T18:00:00Z", "America/Guatemala", 7],
    ["de noche, cuando en UTC ya es mañana", "2026-12-15T05:59:59Z", "America/Guatemala", 1],
    ["en la medianoche exacta", "2026-12-15T06:00:00Z", "America/Guatemala", 2],
    ["al este de UTC", "2026-12-14T15:00:00Z", "Asia/Tokyo", 2],
  ])("%s", (_caso, instante, zona, dia) => {
    expect(diaSemana(new Date(instante), zona)).toBe(dia);
  });
});

describe("Doc 02: turno nocturno", () => {
  it.each([
    ["08:00", "17:00", false],
    ["22:00", "06:00", true],
    ["16:00", "00:00", true],
    ["00:00", "08:00", false],
  ])("de %s a %s: %s", (entrada, salida, nocturno) => {
    expect(esNocturno({ entrada, salida })).toBe(nocturno);
  });
});
