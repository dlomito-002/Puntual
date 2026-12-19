import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SOLICITUDES_POR_VENTANA } from "../src/autenticacion/limitador-intentos.js";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp } from "./apoyo.js";

const INICIO = "2026-12-14T18:00:00.000Z";
const FIN = "2026-12-14T20:00:00.000Z";

interface RespuestaInyectada {
  statusCode: number;
  json: () => unknown;
}

describe("Solicitudes de horas extras (B3, B5, C1)", () => {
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

  const insertar = async (sql: string, params: unknown[]): Promise<string> =>
    (await su.query<{ id: string }>(sql, params)).rows[0]?.id ?? "";
  const crearParque = (nombre: string, centro: string) =>
    insertar(
      `INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, centro_costo_id)
       VALUES ($1, $2, $3, 14.6, -90.5, $4) RETURNING id`,
      [equipo.empresa, `PQ-${randomUUID().slice(0, 8)}`, nombre, centro],
    );
  const crearJornada = (salidaDentro = true) =>
    insertar(
      `INSERT INTO jornada (empresa_id, empleado_id, parque_id, entrada_en, salida_en, entrada_lat, entrada_lon,
         entrada_precision_metros, entrada_dentro_geocerca, entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros,
         salida_lat, salida_lon, salida_precision_metros, salida_dentro_geocerca)
       VALUES ($1, $2, $3, '2026-12-14T12:00:00Z', '2026-12-14T20:00:00Z', 0, 0, 1, true, 0, 0, 1, 0, 0, 1, $4) RETURNING id`,
      [equipo.empresa, equipo.empleado, parque, salidaDentro],
    );

  const pedir = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload ? { payload } : {}),
    }) as Promise<RespuestaInyectada>;
  const cuerpo = (cambios: object = {}) => ({
    parqueId: parque,
    centroCostoId: equipo.rama,
    inicio: INICIO,
    fin: FIN,
    justificacion: "Cierre del evento del sábado",
    ...cambios,
  });
  const solicitar = (cambios: object = {}, cookie = empleado) => pedir("POST", "/solicitudes", cookie, cuerpo(cambios));
  const datos = (r: RespuestaInyectada) => (r.json() as { datos: unknown }).datos;
  const codigo = (r: RespuestaInyectada) => [r.statusCode, (r.json() as { error?: { codigo: string } }).error?.codigo];
  const idDe = async (peticion: Promise<RespuestaInyectada>) => (datos(await peticion) as { id: string }).id;
  const accion = (id: string, nombre: string, cookie: string, payload?: object) =>
    pedir("POST", `/solicitudes/${id}/${nombre}`, cookie, payload);
  const mias = async (cookie = empleado) => datos(await pedir("GET", "/solicitudes", cookie));
  const bandeja = async (cookie = admin) => datos(await pedir("GET", "/solicitudes/pendientes", cookie));

  it("B3 / B5: crea la solicitud pendiente y la persona la ve en su lista", async () => {
    const r = await solicitar();
    expect(r.statusCode).toBe(201);
    expect(datos(r)).toEqual({
      id: expect.any(String),
      inicio: INICIO,
      fin: FIN,
      parque: { id: parque, nombre: "Parque Central" },
      centro: { id: equipo.rama, codigo: expect.stringMatching(/^CC-/), nombre: "Centro" },
      jornadaId: null,
      justificacion: "Cierre del evento del sábado",
      estado: "pendiente",
      comentario: null,
      creadaEn: expect.any(String),
    });
    expect(await mias()).toEqual([datos(r)]);
    expect(await mias(admin)).toEqual([]);
  });

  it("C1: la bandeja muestra quién, dónde, cuándo, por qué y la jornada que la respalda", async () => {
    const jornadaId = await crearJornada();
    await solicitar({ jornadaId });
    const sinJornada = await idDe(solicitar({ inicio: FIN, fin: "2026-12-14T21:00:00Z" }));
    expect(await bandeja()).toEqual([
      {
        id: expect.any(String),
        empleado: { id: equipo.empleado, nombre: "Persona API" },
        inicio: INICIO,
        fin: FIN,
        parque: { id: parque, nombre: "Parque Central" },
        centro: { id: equipo.rama, codigo: expect.any(String), nombre: "Centro" },
        justificacion: "Cierre del evento del sábado",
        creadaEn: expect.any(String),
        jornada: {
          id: jornadaId,
          parque: { id: parque, nombre: "Parque Central" },
          entradaEn: "2026-12-14T12:00:00.000Z",
          entradaDentro: true,
          salidaEn: "2026-12-14T20:00:00.000Z",
          salidaDentro: true,
        },
      },
      expect.objectContaining({ id: sinJornada, jornada: null }),
    ]);
  });

  it("C1 / B5: aprobar con comentario; la persona ve el resultado y sale de la bandeja", async () => {
    const id = await idDe(solicitar());
    const r = await accion(id, "aprobar", admin, { comentario: "  Visto con el cliente \n" });
    expect([r.statusCode, datos(r)]).toEqual([200, { aprobada: true }]);
    expect(await mias()).toMatchObject([{ id, estado: "aprobada", comentario: "Visto con el cliente" }]);
    expect(await bandeja()).toEqual([]);
    expect(codigo(await accion(id, "rechazar", admin, {}))).toEqual([409, "SOLICITUD_NO_PENDIENTE"]);
  });

  it("C1: el comentario es opcional, también al rechazar", async () => {
    const id = await idDe(solicitar());
    expect(datos(await accion(id, "rechazar", admin, { comentario: "   " }))).toEqual({ rechazada: true });
    expect(await mias()).toMatchObject([{ id, estado: "rechazada", comentario: null }]);
    const otra = await idDe(solicitar());
    expect((await accion(otra, "aprobar", admin, {})).statusCode).toBe(200);
    const larga = await idDe(solicitar({ inicio: FIN, fin: "2026-12-14T21:00:00Z" }));
    expect(codigo(await accion(larga, "aprobar", admin, { comentario: "x".repeat(2001) }))).toEqual([400, "SOLICITUD_INVALIDA"]);
  });

  it("RN-27 / B5: cancelar la propia pendiente; se conserva y deja la bandeja", async () => {
    const id = await idDe(solicitar());
    expect(codigo(await accion(id, "cancelar", admin))).toEqual([404, "NO_ENCONTRADO"]);
    expect(datos(await accion(id, "cancelar", empleado))).toEqual({ cancelada: true });
    expect(await mias()).toMatchObject([{ id, estado: "cancelada" }]);
    expect(await bandeja()).toEqual([]);
    expect(codigo(await accion(id, "cancelar", empleado))).toEqual([409, "SOLICITUD_NO_PENDIENTE"]);
    expect(codigo(await accion(id, "aprobar", admin, {}))).toEqual([409, "SOLICITUD_NO_PENDIENTE"]);
  });

  it("RN-28: un admin no revisa la suya, ni la ve en su bandeja", async () => {
    const id = await idDe(solicitar({}, admin));
    expect(await bandeja()).toEqual([]);
    expect(codigo(await accion(id, "aprobar", admin, {}))).toEqual([403, "SOLICITUD_PROPIA"]);
    expect(await mias(admin)).toMatchObject([{ id, estado: "pendiente" }]);
  });

  it("RN-30 / RP-01: un empleado no revisa, y un admin solo a su equipo", async () => {
    const id = await idDe(solicitar());
    const ajeno = await crearSesion(su, (await crearEquipo(su)).admin);
    expect(codigo(await pedir("GET", "/solicitudes/pendientes", empleado))).toEqual([403, "SIN_PERMISO"]);
    expect(await bandeja(ajeno)).toEqual([]);
    for (const nombre of ["aprobar", "rechazar"]) {
      expect(codigo(await accion(id, nombre, empleado, {}))).toEqual([403, "SIN_PERMISO"]);
      expect(codigo(await accion(id, nombre, ajeno, {}))).toEqual([404, "NO_ENCONTRADO"]);
      expect(codigo(await accion(randomUUID(), nombre, admin, {}))).toEqual([404, "NO_ENCONTRADO"]);
      expect(codigo(await accion("no-es-un-id", nombre, admin, {}))).toEqual([400, "SOLICITUD_INVALIDA"]);
    }
    expect(codigo(await pedir("GET", "/solicitudes"))).toEqual([401, "SIN_SESION"]);
  });

  it("RN-24 / RNF-11: el solape se explica, también al enviar dos veces a la vez", async () => {
    const dobles = await Promise.all([solicitar(), solicitar()]);
    expect(dobles.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(codigo(await solicitar({ fin: "2026-12-14T19:00:00Z" }))).toEqual([409, "SOLICITUD_SOLAPADA"]);
  });

  it("RN-23 / RN-25 / RN-26: cada motivo de rechazo es distinguible", async () => {
    const deRaiz = await crearParque("De la raíz", equipo.raiz);
    expect(codigo(await solicitar({ centroCostoId: equipo.raiz }))).toEqual([400, "CENTRO_NO_HABILITADO"]);
    expect(codigo(await solicitar({ parqueId: deRaiz, centroCostoId: equipo.raiz }))).toEqual([403, "LUGAR_NO_PERMITIDO"]);
    expect(codigo(await solicitar({ jornadaId: await crearJornada(false) }))).toEqual([400, "JORNADA_NO_VALIDA"]);
    const jornadaId = await crearJornada();
    expect((await solicitar({ jornadaId })).statusCode).toBe(201);
    const otra = { jornadaId, inicio: "2026-12-14T13:00:00Z", fin: "2026-12-14T14:00:00Z" };
    expect(codigo(await solicitar(otra))).toEqual([409, "JORNADA_YA_USADA"]);
  });

  it("B3: rechaza rangos y justificaciones que no valen", async () => {
    for (const fin of [INICIO, "2026-12-14T17:00:00Z", "2026-12-15T18:00:00.001Z"]) {
      expect(codigo(await solicitar({ fin }))).toEqual([400, "RANGO_INVALIDO"]);
    }
    for (const malo of [
      { justificacion: "  corta   " },
      { justificacion: "x".repeat(2001) },
      { justificacion: "con un nulo \0 dentro" },
      // Diez unidades UTF-16, pero solo cinco caracteres: lo detecta la base de datos.
      { justificacion: "🌳🌳🌳🌳🌳" },
      { inicio: "2026-12-14" },
      { inicio: "2026-12-14T18:00:00" },
      { fin: 1 },
      { parqueId: "x" },
      { jornadaId: "x" },
      { centroCostoId: undefined },
    ]) {
      expect(codigo(await solicitar(malo))).toEqual([400, "SOLICITUD_INVALIDA"]);
    }
    // Una hora local con su desfase es el mismo instante.
    expect(datos(await solicitar({ inicio: "2026-12-14T12:00:00-06:00" }))).toMatchObject({ inicio: INICIO });
  });

  it("RN-22 / RP-04: no admite que el cliente diga quién, el estado ni el revisor", async () => {
    for (const extra of [{ empleadoId: equipo.admin }, { empresaId: equipo.empresa }, { estado: "aprobada" }, { revisadoPor: equipo.admin }]) {
      expect(codigo(await solicitar(extra))).toEqual([400, "SOLICITUD_INVALIDA"]);
    }
    const id = await idDe(solicitar());
    expect(codigo(await accion(id, "aprobar", admin, { revisadoPor: equipo.empleado }))).toEqual([400, "SOLICITUD_INVALIDA"]);
  });

  it("RN-23: ofrece los centros habilitados y activos de un lugar de su alcance, primero el principal", async () => {
    const habilitar = (activo: boolean) =>
      su.query(
        `WITH c AS (INSERT INTO centro_costo (empresa_id, codigo, nombre, padre_id) VALUES ($1, $2, 'Adicional', $3) RETURNING id)
         INSERT INTO parque_centro (empresa_id, parque_id, centro_costo_id, activo) SELECT $1, $4, id, $5 FROM c`,
        [equipo.empresa, `CC-${randomUUID().slice(0, 8)}`, equipo.raiz, parque, activo],
      );
    await habilitar(true);
    await habilitar(false);
    const centros = async (id: string, cookie = empleado) => datos(await pedir("GET", `/parques/${id}/centros`, cookie));
    expect(await centros(parque)).toEqual([
      { id: equipo.rama, codigo: expect.any(String), nombre: "Centro" },
      { id: expect.any(String), codigo: expect.any(String), nombre: "Adicional" },
    ]);
    expect(await centros(await crearParque("De la raíz", equipo.raiz))).toEqual([]);
    expect(codigo(await pedir("GET", "/parques/x/centros", empleado))).toEqual([400, "SOLICITUD_INVALIDA"]);
  });

  it("B5: el nombre del lugar se sigue viendo tras un traslado", async () => {
    await solicitar();
    await su.query("UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [equipo.empleado, equipo.raiz]);
    expect(await mias(await crearSesion(su, equipo.empleado))).toMatchObject([{ parque: { nombre: "Parque Central" } }]);
  });

  it("RNF-09: frena las solicitudes en bucle, sin contar las que se rechazan al validar", async () => {
    expect(codigo(await solicitar({ fin: INICIO }))).toEqual([400, "RANGO_INVALIDO"]);
    for (let i = 0; i < SOLICITUDES_POR_VENTANA; i += 1) {
      const id = await idDe(solicitar());
      expect((await accion(id, "cancelar", empleado)).statusCode).toBe(200);
    }
    expect(codigo(await solicitar())).toEqual([429, "DEMASIADAS_HORAS_EXTRA"]);
  });

  it("RNF-09: una ráfaga simultánea tampoco se salta el tope", async () => {
    const hora = (i: number) => new Date(Date.parse(INICIO) + i * 3_600_000).toISOString();
    const rafaga = await Promise.all(
      Array.from({ length: SOLICITUDES_POR_VENTANA + 5 }, (_, i) => solicitar({ inicio: hora(i), fin: hora(i + 1) })),
    );
    expect(rafaga.filter((r) => r.statusCode === 201)).toHaveLength(SOLICITUDES_POR_VENTANA);
    expect(rafaga.filter((r) => r.statusCode === 429)).toHaveLength(5);
  });

  it("RP-02: de baja no puede solicitar", async () => {
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [equipo.empleado]);
    expect(codigo(await solicitar())).toEqual([403, "ACCESO_BLOQUEADO"]);
  });
});
