import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp } from "./apoyo.js";
import { CENTRO, crearJornada, crearParqueDe, el, iso, type OpcionesJornada } from "./jornada-de-prueba.js";

interface Respuesta {
  jornadas: { id: string; empleado: { id: string } }[];
  siguiente: string | null;
}

describe("Cumplimiento del equipo (C4)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let admin: string;
  let empleado: string;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    admin = await crearSesion(su, equipo.admin);
    empleado = await crearSesion(su, equipo.empleado);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const crearParque = (de: Equipo = equipo) => crearParqueDe(su, de);
  const jornada = (parque: string, entrada: string, salida: string | null, opciones: OpcionesJornada = {}) =>
    crearJornada(su, parque, entrada, salida, { de: equipo, ...opciones });
  const pedir = async (consulta = "", cookie = admin) => {
    const r = await app.inject({ method: "GET", url: `/equipo/jornadas${consulta}`, headers: { cookie } });
    const { datos, error } = r.json<{ datos: Respuesta; error?: { codigo: string } }>();
    return { estado: r.statusCode, datos, codigo: error?.codigo };
  };
  const ids = async (consulta = "") => (await pedir(consulta)).datos.jornadas.map(({ id }) => id);

  it("cada jornada trae su horario, sus incidencias y sus minutos extra, la más reciente primero", async () => {
    const parque = await crearParque();
    const tarde = await jornada(parque, el(14, "08:25"), el(14, "18:05"), { programada: [el(14, "08:00"), el(14, "17:00")] });
    const abierta = await jornada(parque, el(15, "08:00"), null);
    const { datos, estado } = await pedir();
    expect(estado).toBe(200);
    const comun = { empleado: { id: equipo.empleado, nombre: "Persona API" }, parque: { id: parque, nombre: "Parque Central" }, entradaDentro: true };
    expect(datos).toEqual({
      jornadas: [
        {
          ...comun,
          id: abierta,
          entradaEn: iso(el(15, "08:00")),
          salidaEn: null,
          salidaDentro: null,
          programada: null,
          minutosExtra: 0,
          incidencias: [],
          version: expect.any(String),
          ajustada: false,
        },
        {
          ...comun,
          id: tarde,
          entradaEn: iso(el(14, "08:25")),
          salidaEn: iso(el(14, "18:05")),
          salidaDentro: true,
          programada: { entrada: iso(el(14, "08:00")), salida: iso(el(14, "17:00")) },
          minutosExtra: 65,
          incidencias: [{ tipo: "llegada_tarde", minutos: 25, detalle: null }],
          version: expect.any(String),
          ajustada: false,
        },
      ],
      siguiente: null,
    });
  });

  it("se filtra por persona y por lo que hay que mirar: incidencias o marcajes fuera del parque", async () => {
    const parque = await crearParque();
    const normal = await jornada(parque, el(10, "08:00"), el(10, "17:00"));
    const imprecisa = await jornada(parque, el(11, "08:00"), el(11, "17:00"), { precision: 300 });
    const fuera = await jornada(parque, el(12, "08:00"), el(12, "17:00"), { dentro: false });
    const delAdmin = await jornada(parque, el(13, "08:00"), el(13, "17:00"), { persona: equipo.admin });
    expect(await ids()).toEqual([delAdmin, fuera, imprecisa, normal]);
    expect(await ids("?revisar=true")).toEqual([fuera, imprecisa]);
    expect(await ids(`?persona=${equipo.admin}`)).toEqual([delAdmin]);
    expect(await ids(`?persona=${equipo.admin}&revisar=true`)).toEqual([]);
  });

  /** Jornadas ya cerradas, de tres en tres con la misma entrada. */
  const muchas = async (cuantas: number) => {
    await su.query(
      `INSERT INTO jornada (empresa_id, empleado_id, parque_id, entrada_en, entrada_lat, entrada_lon, entrada_precision_metros,
                            entrada_dentro_geocerca, entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros, salida_en)
       SELECT $1, $2, $3, '2026-11-01T14:00:00.123456Z'::timestamptz + (n / 3) * interval '1 microsecond', $4, $5, 5, true, $4, $5,
              100, '2026-12-01T14:00:00Z'
         FROM generate_series(1, $6::int) n`,
      [equipo.empresa, equipo.empleado, await crearParque(), CENTRO.lat, CENTRO.lon, cuantas],
    );
  };
  const masDesde = async ({ siguiente }: Respuesta) =>
    (await pedir(`?antes=${encodeURIComponent(siguiente ?? "")}`)).datos;

  it("se pide por páginas sin repetir ni saltarse jornadas, aunque empiecen a la vez", async () => {
    await muchas(70);
    const primera = (await pedir()).datos;
    expect(primera.jornadas).toHaveLength(50);
    const segunda = await masDesde(primera);
    expect(segunda.siguiente).toBeNull();
    expect(new Set([...primera.jornadas, ...segunda.jornadas].map(({ id }) => id)).size).toBe(70);
    expect(segunda.jornadas).toHaveLength(20);
  });

  it("sigue por donde iba aunque cambie la última jornada que se vio", async () => {
    await muchas(70);
    const primera = (await pedir()).datos;
    await su.query("UPDATE jornada SET entrada_en = '2020-01-01' WHERE id = $1", [primera.jornadas.at(-1)?.id]);
    expect((await masDesde(primera)).jornadas).toHaveLength(21);
  });

  it("una página justa no anuncia otra vacía", async () => {
    await muchas(50);
    const { jornadas, siguiente } = (await pedir()).datos;
    expect(jornadas).toHaveLength(50);
    expect(siguiente).toBeNull();
  });

  it("RP-01: un empleado no entra, y un admin no ve otras empresas ni preguntando por la persona", async () => {
    const ajeno = await crearEquipo(su);
    await jornada(await crearParque(ajeno), el(14, "08:00"), el(14, "17:00"), { de: ajeno });
    expect(await pedir("", empleado)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
    expect(await ids()).toEqual([]);
    expect(await ids(`?persona=${ajeno.empleado}`)).toEqual([]);
  });

  it.each(["?persona=otra", "?antes=1", "?antes=5_1", "?antes=999999999999999999999_00000000-0000-4000-8000-000000000009", "?revisar=quizas", "?limite=5000"])("rechaza %s", async (consulta) => {
    expect(await pedir(consulta)).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
  });

  it("B1: la persona ve sus propias incidencias en el resumen", async () => {
    await jornada(await crearParque(), el(14, "08:00"), el(14, "17:00"), { precision: 300 });
    const r = await app.inject({ method: "GET", url: "/jornadas/resumen", headers: { cookie: empleado } });
    expect(r.json().datos.ultimas).toMatchObject([
      { incidencias: [{ tipo: "gps_impreciso", minutos: null, detalle: "entrada 300 m, máximo 100 m" }] },
    ]);
  });
});
