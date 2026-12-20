import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp } from "./apoyo.js";
import { crearJornada, crearParqueDe, el, iso } from "./jornada-de-prueba.js";

const ID_INEXISTENTE = "00000000-0000-4000-8000-000000000009";

describe("Ajuste de una jornada (C4)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let admin: string;
  let empleado: string;
  let parque: string;
  let id: string;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    admin = await crearSesion(su, equipo.admin);
    empleado = await crearSesion(su, equipo.empleado);
    parque = await crearParqueDe(su, equipo);
    id = await crearJornada(su, parque, el(14, "08:40"), el(14, "17:00"), {
      de: equipo,
      programada: [el(14, "08:00"), el(14, "17:00")],
    });
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const pedir = async (method: "GET" | "POST", url: string, cookie: string, payload?: object) => {
    const r = await app.inject({ method, url, headers: { cookie }, ...(payload && { payload }) });
    const { datos, error } = r.json<{ datos?: unknown; error?: { codigo: string } }>();
    return { estado: r.statusCode, datos, codigo: error?.codigo };
  };
  const vista = async (cual = id) => {
    const { datos } = await pedir("GET", "/equipo/jornadas", admin);
    return (datos as { jornadas: { id: string; version: string }[] }).jornadas.find((jornada) => jornada.id === cual);
  };
  const ajustar = async (cambios: object = {}, { cual = id, cookie = admin } = {}) =>
    pedir("POST", `/equipo/jornadas/${cual}/ajuste`, cookie, {
      version: (await vista(cual))?.version ?? "marcada",
      motivo: "Olvidó marcar",
      ...cambios,
    });
  const historial = (cookie = admin, cual = id) => pedir("GET", `/jornadas/${cual}/ajustes`, cookie);

  it("RN-20: corrige las horas, recalcula las incidencias y deja el historial a la vista de la persona", async () => {
    const r = await ajustar({ entradaEn: el(14, "08:00"), salidaEn: "2026-12-14T23:15:00Z", motivo: "  El GPS no cargaba \n" });
    expect(r).toEqual({ estado: 201, datos: { id: expect.any(String) }, codigo: undefined });
    expect(await vista()).toMatchObject({
      entradaEn: iso(el(14, "08:00")),
      salidaEn: iso(el(14, "17:15")),
      minutosExtra: 15,
      incidencias: [],
      ajustada: true,
    });
    for (const cookie of [admin, empleado]) {
      expect(await historial(cookie)).toEqual({
        estado: 200,
        codigo: undefined,
        datos: {
          empleado: "Persona API",
          parque: "Parque Central",
          ajustes: [
            {
              id: (r.datos as { id: string }).id,
              motivo: "El GPS no cargaba",
              autor: "Persona API",
              creadoEn: expect.any(String),
              anterior: {
                entradaEn: iso(el(14, "08:40")),
                salidaEn: iso(el(14, "17:00")),
                incidencias: [{ tipo: "llegada_tarde", minutos: 40, detalle: null }],
              },
              nueva: { entradaEn: iso(el(14, "08:00")), salidaEn: iso(el(14, "17:15")) },
            },
          ],
        },
      });
    }
    const resumen = await pedir("GET", "/jornadas/resumen", empleado);
    expect(resumen.datos).toMatchObject({ ultimas: [{ id, ajustada: true }] });
  });

  it("al filtrar lo que hay que revisar, no cuentan las incidencias ya corregidas", async () => {
    const revisar = async () =>
      ((await pedir("GET", "/equipo/jornadas?revisar=true", admin)).datos as { jornadas: object[] }).jornadas;
    expect(await revisar()).toHaveLength(1);
    await ajustar({ entradaEn: el(14, "08:00") });
    expect(await revisar()).toEqual([]);
  });

  it("cierra una jornada que se quedó abierta", async () => {
    const abierta = await crearJornada(su, parque, el(15, "08:00"), null, { de: equipo });
    expect(await ajustar({ salidaEn: el(15, "12:00") }, { cual: abierta })).toMatchObject({ estado: 201 });
    expect(await vista(abierta)).toMatchObject({ salidaEn: iso(el(15, "12:00")), salidaDentro: null });
  });

  it("sin ajustes, el historial está vacío", async () => {
    expect((await historial(empleado)).datos).toEqual({ empleado: "Persona API", parque: "Parque Central", ajustes: [] });
  });

  it.each([
    ["la salida antes de la entrada", { salidaEn: el(14, "08:00") }, 400, "SALIDA_ANTERIOR"],
    ["una hora futura", { salidaEn: "2999-01-01T00:00:00Z" }, 400, "HORA_FUTURA"],
    ["las mismas horas", { salidaEn: el(14, "17:00") }, 400, "AJUSTE_SIN_CAMBIOS"],
    ["ninguna hora", {}, 400, "AJUSTE_SIN_CAMBIOS"],
    ["las horas de otra jornada", { salidaEn: el(15, "09:00") }, 409, "JORNADA_SOLAPADA"],
    ["una versión vieja", { salidaEn: el(14, "17:30"), version: "marcada:abierta" }, 409, "JORNADA_CAMBIADA"],
    ["sin motivo", { salidaEn: el(14, "17:30"), motivo: undefined }, 400, "SOLICITUD_INVALIDA"],
    ["con un motivo en blanco", { salidaEn: el(14, "17:30"), motivo: " \n" }, 400, "SOLICITUD_INVALIDA"],
    ["con un motivo enorme", { salidaEn: el(14, "17:30"), motivo: "a".repeat(501) }, 400, "SOLICITUD_INVALIDA"],
    ["una hora sin zona", { salidaEn: "2026-12-14T17:30:00" }, 400, "SOLICITUD_INVALIDA"],
    ["sin decir la versión", { salidaEn: el(14, "17:30"), version: undefined }, 400, "SOLICITUD_INVALIDA"],
    ["campos de más", { salidaEn: el(14, "17:30"), salidaDentro: true }, 400, "SOLICITUD_INVALIDA"],
  ])("no admite %s", async (_caso, cambios, estado, codigo) => {
    await crearJornada(su, parque, el(15, "08:00"), el(15, "17:00"), { de: equipo });
    expect(await ajustar(cambios)).toMatchObject({ estado, codigo });
    expect(await vista()).toMatchObject({ ajustada: false });
  });

  it("RP-01: un empleado no ajusta, y lo de otra empresa no existe", async () => {
    expect(await ajustar({ salidaEn: el(14, "17:30") }, { cookie: empleado })).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
    const ajeno = await crearEquipo(su);
    const suya = await crearJornada(su, await crearParqueDe(su, ajeno), el(14, "08:00"), el(14, "17:00"), { de: ajeno });
    for (const cual of [suya, ID_INEXISTENTE]) {
      expect(await ajustar({ salidaEn: el(14, "17:30") }, { cual })).toMatchObject({ estado: 404, codigo: "NO_ENCONTRADO" });
      for (const cookie of [admin, empleado]) {
        expect(await historial(cookie, cual)).toMatchObject({ estado: 404, codigo: "NO_ENCONTRADO" });
      }
    }
    expect(await ajustar({}, { cual: "otra" })).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
    expect(await historial(admin, "otra")).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
  });
});
