import { describe, expect, it } from "vitest";
import { detectarHorasExtra, inicioDeteccion, type JornadaConExtra, type SolicitudViva } from "../../src/index.js";

const AHORA = new Date("2026-12-19T18:00:00.000Z");
const en = (hora: string): Date => new Date(`2026-12-18T${hora}Z`);

/** Salida programada a las 17:00 y real a las 18:05:42: 65 minutos extra. */
const jornada = (cambios: Partial<JornadaConExtra> = {}): JornadaConExtra => ({
  id: "j1",
  entradaEn: en("08:00:00.000"),
  salidaEn: en("18:05:42.500"),
  minutosExtra: 65,
  ...cambios,
});
const solicitud = (cambios: Partial<SolicitudViva> = {}): SolicitudViva => ({
  jornadaId: null,
  inicio: en("17:00:00.000"),
  fin: en("18:00:00.000"),
  ...cambios,
});
const detectadas = (jornadas: JornadaConExtra[], vivas: SolicitudViva[] = []) =>
  detectarHorasExtra(jornadas, vivas, AHORA).map(({ id }) => id);

describe("RN-32: horas extra detectadas", () => {
  it("propone desde la salida menos los minutos extra hasta la salida real", () => {
    expect(detectarHorasExtra([jornada()], [], AHORA)).toEqual([
      { ...jornada(), inicio: en("17:00:42.500"), fin: en("18:05:42.500") },
    ]);
  });

  it("el inicio nunca es anterior a la entrada", () => {
    const tardia = jornada({ entradaEn: en("17:30:00.000"), salidaEn: en("18:00:30.000"), minutosExtra: 31 });
    expect(detectarHorasExtra([tardia], [], AHORA)[0]?.inicio).toEqual(en("17:30:00.000"));
  });

  it.each([
    [14, []],
    [15, ["j1"]],
  ])("con %i minutos extra: %j", (minutosExtra, esperadas) => {
    expect(detectadas([jornada({ minutosExtra })])).toEqual(esperadas);
  });

  it("mira los últimos 14 días, por la salida", () => {
    const limite = inicioDeteccion(AHORA);
    expect(limite).toEqual(new Date("2026-12-05T18:00:00.000Z"));
    const justo = jornada({ id: "justo", entradaEn: new Date("2026-12-01T08:00:00Z"), salidaEn: limite });
    const antes = jornada({ id: "antes", salidaEn: new Date(limite.getTime() - 1) });
    expect(detectadas([justo, antes])).toEqual(["justo"]);
  });

  it("de la más reciente a la más antigua", () => {
    const anterior = jornada({ id: "j0", entradaEn: new Date("2026-12-17T08:00:00Z"), salidaEn: new Date("2026-12-17T18:00:00Z") });
    expect(detectadas([anterior, jornada()])).toEqual(["j1", "j0"]);
  });

  it("RN-26: no propone la que ya respalda una solicitud viva, aunque le hayan ajustado la salida", () => {
    const deOtroRato = solicitud({ jornadaId: "j1", inicio: en("10:00:00.000"), fin: en("10:30:00.000") });
    expect(detectadas([jornada(), jornada({ id: "j2" })], [deOtroRato])).toEqual(["j2"]);
  });

  const pedido = (desde: string, hasta: string) => solicitud({ inicio: en(`${desde}.000`), fin: en(`${hasta}.000`) });
  it.each([
    ["todo", [pedido("16:00:00", "19:00:00")]],
    ["todo menos 5 min 42 s", [pedido("17:00:00", "18:00:00")]],
    ["todo entre varias", [pedido("17:00:00", "17:30:00"), pedido("17:30:00", "18:05:00")]],
    ["trozos que dejan huecos de menos de 15 minutos", [pedido("17:15:00", "17:50:43")]],
  ])("no propone lo que ya se pidió por adelantado: %s", (_caso, vivas) => {
    expect(detectadas([jornada()], vivas)).toEqual([]);
  });

  it.each([
    ["el final", [pedido("17:00:00", "17:50:00")], "17:50:00.000", "18:05:42.500"],
    ["el principio", [pedido("17:30:00", "19:00:00")], "17:00:42.500", "17:30:00.000"],
    ["el hueco más largo", [pedido("17:20:00", "17:25:00")], "17:25:00.000", "18:05:42.500"],
    ["el del medio", [pedido("17:40:00", "18:10:00"), pedido("16:00:00", "17:05:00")], "17:05:00.000", "17:40:00.000"],
  ])("RN-24: si pidió una parte, propone solo lo que falta: %s", (_caso, vivas, inicio, fin) => {
    expect(detectarHorasExtra([jornada()], vivas, AHORA)).toEqual([{ ...jornada(), inicio: en(inicio), fin: en(fin) }]);
  });

  it.each(["2026-12-17", "2026-12-19"])("una solicitud de otro día (%s) no cambia lo que se propone", (dia) => {
    const deOtroDia = solicitud({ inicio: new Date(`${dia}T10:00:00Z`), fin: new Date(`${dia}T20:00:00Z`) });
    expect(detectarHorasExtra([jornada()], [deOtroDia], AHORA)).toEqual(detectarHorasExtra([jornada()], [], AHORA));
  });
});
