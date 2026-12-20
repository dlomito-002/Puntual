import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, hacerSuperadmin, levantarApp } from "./apoyo.js";

const DE_FABRICA = { zonaHoraria: "America/Guatemala", precisionGpsMaxima: 100 };

describe("Configuración de la empresa (C7)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let superadmin: string;

  beforeAll(async () => {
    app = await levantarApp({ origenesPermitidos: ["https://app.carrousel.test"] });
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    await hacerSuperadmin(su, equipo.admin);
    superadmin = await crearSesion(su, equipo.admin);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const pedir = async (method: "GET" | "PATCH", cookie: string, payload?: object, cabeceras: object = {}) => {
    const r = await app.inject({ method, url: "/empresa", headers: { cookie, ...cabeceras }, ...(payload ? { payload } : {}) });
    const { datos, error } = r.json<{ datos?: unknown; error?: { codigo: string } }>();
    return { estado: r.statusCode, datos, codigo: error?.codigo };
  };

  it("el super admin la ve y la cambia, y la zona llega al perfil de toda la empresa", async () => {
    expect(await pedir("GET", superadmin)).toMatchObject({ estado: 200, datos: DE_FABRICA });
    const nueva = { zonaHoraria: "America/Mexico_City", precisionGpsMaxima: 50 };
    expect(await pedir("PATCH", superadmin, nueva)).toMatchObject({ estado: 200, datos: nueva });
    expect(await pedir("GET", superadmin)).toMatchObject({ datos: nueva });
    const yo = await app.inject({ method: "GET", url: "/yo", headers: { cookie: await crearSesion(su, equipo.empleado) } });
    expect(yo.json()).toMatchObject({ datos: { empresa: { zonaHoraria: "America/Mexico_City" } } });
  });

  it("solo cambia lo que se envía", async () => {
    expect((await pedir("PATCH", superadmin, { precisionGpsMaxima: 1000 })).datos).toEqual({ ...DE_FABRICA, precisionGpsMaxima: 1000 });
    expect((await pedir("PATCH", superadmin, { zonaHoraria: "America/Bogota" })).datos).toEqual({
      zonaHoraria: "America/Bogota",
      precisionGpsMaxima: 1000,
    });
    expect((await pedir("PATCH", superadmin, {})).datos).toEqual({ zonaHoraria: "America/Bogota", precisionGpsMaxima: 1000 });
  });

  // Las dos primeras las admite Postgres pero no Intl; las dos siguientes, al revés: hacen falta las dos comprobaciones.
  it.each(["posix/America/Guatemala", "localtime", "america/guatemala", "-06:00", "Marte/Olympus", ""])(
    "RNF-15: rechaza la zona «%s», con la que no se podría calcular",
    async (zonaHoraria) => {
      expect(await pedir("PATCH", superadmin, { zonaHoraria })).toMatchObject({ estado: 400, codigo: "ZONA_INVALIDA" });
      expect((await pedir("GET", superadmin)).datos).toEqual(DE_FABRICA);
    },
  );

  it.each([
    ["un umbral de menos de 10 m", { precisionGpsMaxima: 9 }],
    ["un umbral de más de 1000 m", { precisionGpsMaxima: 1001 }],
    ["un umbral con decimales", { precisionGpsMaxima: 50.5 }],
    ["un umbral vacío", { precisionGpsMaxima: null }],
    ["campos que no se configuran aquí", { nombre: "Otra", zonaHoraria: "America/Bogota" }],
  ])("rechaza %s", async (_caso, cambios) => {
    expect(await pedir("PATCH", superadmin, cambios)).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
    expect((await pedir("GET", superadmin)).datos).toEqual(DE_FABRICA);
  });

  it("RP-01: ni un empleado ni un admin la ven ni la cambian", async () => {
    const admin = (await crearEquipo(su)).admin;
    for (const persona of [equipo.empleado, admin]) {
      const cookie = await crearSesion(su, persona);
      expect(await pedir("GET", cookie)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
      expect(await pedir("PATCH", cookie, { precisionGpsMaxima: 50 })).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
    }
  });

  it("CSRF: no se cambia desde otro origen", async () => {
    const r = await pedir("PATCH", superadmin, { precisionGpsMaxima: 50 }, { origin: "https://otra.test" });
    expect(r).toMatchObject({ estado: 403, codigo: "ORIGEN_NO_PERMITIDO" });
  });
});
