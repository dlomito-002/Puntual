import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ENTRADAS_POR_VENTANA } from "../src/autenticacion/limitador-intentos.js";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp } from "./apoyo.js";

const CENTRO = { latitud: 14.6349, longitud: -90.5069, precisionMetros: 10 };
const FUERA = { ...CENTRO, latitud: CENTRO.latitud + 0.001 };

interface RespuestaInyectada {
  statusCode: number;
  json: () => unknown;
}

describe("Marcar entrada y salida (B2)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let empleado: string;
  let admin: string;
  let parque: string;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    empleado = await crearSesion(su, equipo.empleado);
    admin = await crearSesion(su, equipo.admin);
    parque = await crearParque("Parque Central", equipo.rama);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  async function crearParque(nombre: string, centro: string, activo = true): Promise<string> {
    const { rows } = await su.query<{ id: string }>(
      `INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, centro_costo_id, activo)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [equipo.empresa, `PQ-${randomUUID().slice(0, 8)}`, nombre, CENTRO.latitud, CENTRO.longitud, centro, activo],
    );
    return rows[0]?.id ?? "";
  }
  const pedir = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload ? { payload } : {}),
    }) as Promise<RespuestaInyectada>;
  const entrar = (cambios: object = {}, cookie = empleado) =>
    pedir("POST", "/jornadas/entrada", cookie, { parqueId: parque, ...CENTRO, ...cambios });
  const salir = (cuerpo: object = CENTRO, cookie = empleado) => pedir("POST", "/jornadas/salida", cookie, cuerpo);
  const actual = async (cookie = empleado) => datos(await pedir("GET", "/jornadas/actual", cookie));
  const codigo = (r: RespuestaInyectada) => [r.statusCode, (r.json() as { error?: { codigo: string } }).error?.codigo];
  const datos = (r: RespuestaInyectada) => (r.json() as { datos: unknown }).datos;

  it("B2: entra, ve su jornada en curso y sale; el servidor dice si estaba dentro", async () => {
    expect(await actual()).toEqual({ jornada: null });
    const entrada = await entrar();
    expect(entrada.statusCode).toBe(201);
    const abierta = {
      id: expect.any(String),
      parque: { id: parque, nombre: "Parque Central" },
      entradaEn: expect.any(String),
      entradaDentro: true,
      salidaEn: null,
      salidaDentro: null,
    };
    expect(datos(entrada)).toEqual(abierta);
    expect(await actual()).toEqual({ jornada: datos(entrada) });

    const salida = await salir(FUERA);
    expect(salida.statusCode).toBe(200);
    expect(datos(salida)).toEqual({ ...(datos(entrada) as object), salidaEn: expect.any(String), salidaDentro: false });
    expect(await actual()).toEqual({ jornada: null });
  });

  it("RN-15: los errores de una jornada abierta de más o de menos son distinguibles", async () => {
    expect(codigo(await salir())).toEqual([409, "SIN_JORNADA_ABIERTA"]);
    const dobles = await Promise.all([entrar(), entrar()]);
    expect(dobles.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(codigo(await entrar())).toEqual([409, "JORNADA_ABIERTA"]);
  });

  it("RNF-09: frena las entradas en bucle, pero nunca una salida", async () => {
    for (let i = 0; i < ENTRADAS_POR_VENTANA; i += 1) {
      expect((await entrar()).statusCode).toBe(201);
      expect((await salir()).statusCode).toBe(200);
    }
    expect(codigo(await entrar())).toEqual([429, "DEMASIADAS_ENTRADAS"]);
    expect(codigo(await salir())).toEqual([409, "SIN_JORNADA_ABIERTA"]);
  });

  it("RN-17: solo ofrece y admite parques activos de su alcance", async () => {
    await crearParque("Cerrado", equipo.rama, false);
    const deRaiz = await crearParque("De la raíz", equipo.raiz);
    const ficha = (id: string, nombre: string) => ({
      id,
      nombre,
      latitud: CENTRO.latitud,
      longitud: CENTRO.longitud,
      radioMetros: 100,
    });
    expect(datos(await pedir("GET", "/parques", empleado))).toEqual([ficha(parque, "Parque Central")]);
    expect(datos(await pedir("GET", "/parques", admin))).toEqual([
      ficha(deRaiz, "De la raíz"),
      ficha(parque, "Parque Central"),
    ]);
    for (const parqueId of [deRaiz, randomUUID()]) {
      expect(codigo(await entrar({ parqueId }))).toEqual([403, "PARQUE_NO_PERMITIDO"]);
    }
  });

  it("RN-17: si desactivan el parque durante el turno puede salir, pero ya no se ofrece", async () => {
    await entrar();
    await su.query("UPDATE parque SET activo = false WHERE id = $1", [parque]);
    expect(datos(await pedir("GET", "/parques", empleado))).toEqual([]);
    expect((await salir()).statusCode).toBe(200);
    expect(codigo(await entrar())).toEqual([403, "PARQUE_NO_PERMITIDO"]);
  });

  it("RN-17: tras un traslado sigue viendo el nombre del parque de su jornada", async () => {
    await entrar();
    await su.query("UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [equipo.empleado, equipo.raiz]);
    expect(await actual(await crearSesion(su, equipo.empleado))).toMatchObject({
      jornada: { parque: { id: parque, nombre: "Parque Central" } },
    });
  });

  it("RP-04 / RNF-13: no admite que el cliente diga quién, cuándo ni si está dentro", async () => {
    for (const extra of [
      { empleadoId: equipo.admin },
      { empresaId: equipo.empresa },
      { entradaEn: "2026-01-01T00:00:00Z" },
      { dentro: true },
    ]) {
      expect(codigo(await entrar(extra))).toEqual([400, "SOLICITUD_INVALIDA"]);
      expect(codigo(await salir({ ...CENTRO, ...extra }))).toEqual([400, "SOLICITUD_INVALIDA"]);
    }
  });

  it("RN-13: rechaza posiciones imposibles o incompletas", async () => {
    for (const malo of [
      { latitud: 90.1 },
      { longitud: -181 },
      { precisionMetros: -1 },
      { precisionMetros: 1e12 },
      { precisionMetros: undefined },
      { latitud: "14.6" },
      { latitud: null },
      { parqueId: "no-es-un-id" },
    ]) {
      expect(codigo(await entrar(malo))).toEqual([400, "SOLICITUD_INVALIDA"]);
    }
    expect((await entrar({ latitud: 1e-9, longitud: 0.123456789012 })).statusCode).toBe(201);
  });

  it("RP-01 / RP-02: exige una persona activa", async () => {
    expect(codigo(await pedir("GET", "/jornadas/actual"))).toEqual([401, "SIN_SESION"]);
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [equipo.empleado]);
    expect(codigo(await entrar())).toEqual([403, "ACCESO_BLOQUEADO"]);
  });

  describe("Resumen (B1, RN-33)", () => {
    const resumen = async (cookie = empleado) => datos(await pedir("GET", "/jornadas/resumen", cookie));
    /** Jornada cerrada, con las horas contadas desde la medianoche local de hoy. */
    const cerrada = (zona: string, desde: string, hasta: string, empleadoId = equipo.empleado) =>
      su.query(
        `INSERT INTO jornada (empresa_id, empleado_id, parque_id, entrada_en, salida_en, entrada_lat, entrada_lon, entrada_precision_metros,
           entrada_dentro_geocerca, entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros)
         SELECT $1, $2, $3, m.medianoche + $5::interval, m.medianoche + $6::interval, 0, 0, 1, true, 0, 0, 1
           FROM (SELECT date_trunc('day', now() AT TIME ZONE $4) AT TIME ZONE $4 AS medianoche) m`,
        [equipo.empresa, empleadoId, parque, zona, desde, hasta],
      );
    /** Zona sin cambios de hora donde ahora son entre las 12:00 y las 12:59: así la prueba vale a cualquier hora. */
    const zonaConMediodia = (): string => {
      const diferencia = 12 - new Date().getUTCHours();
      return diferencia === 0 ? "Etc/GMT" : `Etc/GMT${diferencia > 0 ? "-" : "+"}${Math.abs(diferencia)}`;
    };
    const fijarZona = (zona: string) => su.query("UPDATE empresa SET zona_horaria = $2 WHERE id = $1", [equipo.empresa, zona]);

    it("B1: sin jornadas, todo a cero", async () => {
      expect(await resumen()).toEqual({ minutos: { hoy: 0, semana: 0, mes: 0 }, actual: null, ultimas: [] });
    });

    it("RN-33: cuenta en la zona de la empresa, y solo la parte de hoy de un turno nocturno", async () => {
      const zona = zonaConMediodia();
      await fijarZona(zona);
      await cerrada(zona, "-2 hours", "3 hours");
      await cerrada(zona, "8 hours", "9 hours 30 minutes");
      expect(await resumen()).toMatchObject({ minutos: { hoy: 270 } });
    });

    it("RN-16: no olvida una jornada que empezó antes del mes y terminó hoy", async () => {
      const zona = zonaConMediodia();
      await fijarZona(zona);
      await cerrada(zona, "-60 days", "1 hour");
      expect(await resumen()).toMatchObject({ minutos: { hoy: 60 } });
    });

    it("B1: la abierta va aparte y no suma hasta cerrarla; las últimas, de la más reciente a la más antigua", async () => {
      for (let i = 1; i <= 11; i += 1) {
        await cerrada("UTC", `-${i * 100} days`, `-${i * 100 - 1} days`);
      }
      const abierta = datos(await entrar());
      const r = (await resumen()) as { minutos: object; actual: unknown; ultimas: { id: string; entradaEn: string }[] };
      expect(r.actual).toEqual(abierta);
      expect(r.minutos).toEqual({ hoy: 0, semana: 0, mes: 0 });
      expect(r.ultimas).toHaveLength(10);
      expect(r.ultimas[0]).toEqual({ ...(abierta as object), incidencias: [], ajustada: false });
      const entradas = r.ultimas.map((j) => j.entradaEn);
      expect(entradas).toEqual([...entradas].sort().reverse());
    });

    it("RP-04: es el propio también para un admin, que puede ver las jornadas de su equipo", async () => {
      const zona = zonaConMediodia();
      await fijarZona(zona);
      await cerrada(zona, "1 hour", "2 hours");
      expect(await resumen()).toMatchObject({ minutos: { hoy: 60 } });
      expect(await resumen(admin)).toEqual({ minutos: { hoy: 0, semana: 0, mes: 0 }, actual: null, ultimas: [] });
    });
  });

  it("RN-15: la jornada en curso es la propia, aunque el admin pueda ver la de su equipo", async () => {
    await entrar();
    expect(await actual(admin)).toEqual({ jornada: null });
    expect(codigo(await salir(CENTRO, admin))).toEqual([409, "SIN_JORNADA_ABIERTA"]);
  });
});
