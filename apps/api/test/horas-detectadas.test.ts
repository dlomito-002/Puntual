import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp } from "./apoyo.js";
import { crearJornada, crearParqueDe, type OpcionesJornada } from "./jornada-de-prueba.js";

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
const JUSTIFICACION = "Cierre del evento del sábado";

describe("Horas extra detectadas (B4)", () => {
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
    [empleado, admin] = await Promise.all([crearSesion(su, equipo.empleado), crearSesion(su, equipo.admin)]);
    parque = await crearParqueDe(su, equipo);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  /** Turno de 8 h que debía terminar hace `dias` días y se alargó `extra` minutos. */
  const turno = async (dias: number, extra: number, opciones: OpcionesJornada = {}) => {
    const fin = Date.now() - dias * DIA - extra * MINUTO;
    const instante = (ms: number) => new Date(ms).toISOString();
    const [entrada, programada, salida] = [instante(fin - 480 * MINUTO), instante(fin), instante(fin + extra * MINUTO)];
    const id = await crearJornada(su, parque, entrada, salida, { de: equipo, programada: [entrada, programada], ...opciones });
    return { id, entradaEn: entrada, inicio: programada, fin: salida };
  };
  const pedir = async (method: "GET" | "POST", url: string, cookie = empleado, payload?: object) => {
    const r = await app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
    const { datos, error } = r.json<{ datos?: unknown; error?: { codigo: string } }>();
    return { estado: r.statusCode, datos, codigo: error?.codigo };
  };
  const detectadas = async (cookie = empleado) => (await pedir("GET", "/jornadas/detectadas", cookie)).datos;
  const solicitar = ({ id, inicio, fin }: Awaited<ReturnType<typeof turno>>, cambios: object = {}) =>
    pedir("POST", "/solicitudes", empleado, {
      parqueId: parque,
      centroCostoId: equipo.rama,
      jornadaId: id,
      inicio,
      fin,
      justificacion: JUSTIFICACION,
      ...cambios,
    });

  it("RN-32: las jornadas propias con 15 minutos o más, con el rango que se propone", async () => {
    const hoy = await turno(0.1, 65);
    const ayer = await turno(1, 15);
    await turno(2, 14);
    await turno(15, 60);
    await turno(3, 60, { programada: null });
    expect(await detectadas()).toEqual(
      [hoy, ayer].map(({ id, entradaEn, inicio, fin }) => ({
        id,
        parque: { id: parque, nombre: "Parque Central" },
        entradaEn,
        salidaEn: fin,
        inicio,
        fin,
      })),
    );
  });

  it("RN-31: con la salida fuera del parque no se proponen", async () => {
    await turno(1, 60, { salidaDentro: false });
    expect(await detectadas()).toEqual([]);
  });

  it("RP-04: cada quien ve solo las suyas, también un admin", async () => {
    await turno(1, 60);
    expect(await detectadas(admin)).toEqual([]);
  });

  it("CA: al solicitarla desaparece, y vuelve si se cancela o la rechazan", async () => {
    const jornada = await turno(1, 60);
    for (const [cookie, accion] of [
      [empleado, "cancelar"],
      [admin, "rechazar"],
    ] as const) {
      const { estado, datos } = await solicitar(jornada);
      expect(estado).toBe(201);
      expect(await detectadas()).toEqual([]);
      const { id } = datos as { id: string };
      expect((await pedir("POST", `/solicitudes/${id}/${accion}`, cookie, {})).estado).toBe(200);
      expect(await detectadas()).toMatchObject([{ id: jornada.id }]);
    }
  });

  it("RN-26: aprobada tampoco vuelve, aunque después ajusten la jornada y lo solicitado quede fuera", async () => {
    const jornada = await turno(1, 60);
    const tras = (minutos: number) => new Date(Date.parse(jornada.entradaEn) + minutos * MINUTO).toISOString();
    const { datos } = await solicitar(jornada, { inicio: jornada.entradaEn, fin: tras(30) });
    expect((await pedir("POST", `/solicitudes/${(datos as { id: string }).id}/aprobar`, admin, {})).estado).toBe(200);
    expect(await detectadas()).toEqual([]);
    const { jornadas } = (await pedir("GET", "/equipo/jornadas", admin)).datos as { jornadas: { version: string }[] };
    const ajuste = { version: jornadas[0]?.version, entradaEn: tras(60), motivo: "Entró más tarde" };
    expect((await pedir("POST", `/equipo/jornadas/${jornada.id}/ajuste`, admin, ajuste)).estado).toBe(201);
    expect(await detectadas()).toEqual([]);
  });

  it("cuenta lo pedido por adelantado aunque terminara antes de los 14 días y la jornada, después", async () => {
    const jornada = await turno(13.98, 60);
    const hace14dias = new Date(Date.now() - 14 * DIA).toISOString();
    expect(jornada.inicio < hace14dias && hace14dias < jornada.fin).toBe(true);
    expect((await solicitar(jornada, { jornadaId: undefined, fin: hace14dias })).estado).toBe(201);
    const reciente = await turno(1, 60);
    expect(await detectadas()).toMatchObject([{ id: reciente.id }, { id: jornada.id, inicio: hace14dias }]);
  });

  it("RN-24: lo pedido por adelantado no se vuelve a proponer, y lo que falta se puede solicitar tal cual", async () => {
    const jornada = await turno(1, 60);
    const mitad = new Date(Date.parse(jornada.inicio) + 30 * MINUTO).toISOString();
    const adelantada = { ...jornada, fin: mitad };
    expect((await solicitar(adelantada, { jornadaId: undefined })).estado).toBe(201);
    expect(await detectadas()).toMatchObject([{ id: jornada.id, inicio: mitad, fin: jornada.fin }]);
    expect((await solicitar({ ...jornada, inicio: mitad })).estado).toBe(201);
    expect(await detectadas()).toEqual([]);
  });

  it("RP-04: lo que pidió otra persona de su equipo no tapa lo de un admin", async () => {
    const suya = await turno(1, 60, { persona: equipo.admin });
    expect((await solicitar(await turno(1, 60))).estado).toBe(201);
    expect(await detectadas(admin)).toMatchObject([{ id: suya.id }]);
  });

  it("CA / RN-25: un rango que se sale de la jornada se rechaza", async () => {
    const jornada = await turno(1, 60);
    const despues = new Date(Date.parse(jornada.fin) + MINUTO).toISOString();
    expect(await solicitar(jornada, { fin: despues })).toMatchObject({ estado: 400, codigo: "JORNADA_NO_VALIDA" });
  });

  it("RN-23: los centros del lugar de una jornada propia, aunque la trasladaran después", async () => {
    const { id } = await turno(1, 60);
    const url = `/jornadas/${id}/centros`;
    const deLaRama = [{ id: equipo.rama, codigo: expect.stringMatching(/^CC-/), nombre: "Centro" }];
    expect(await pedir("GET", url)).toMatchObject({ estado: 200, datos: deLaRama });
    await su.query("UPDATE perfil SET centro_costo_id = $1 WHERE id = $2", [equipo.raiz, equipo.empleado]);
    empleado = await crearSesion(su, equipo.empleado);
    expect(await pedir("GET", `/parques/${parque}/centros`)).toMatchObject({ datos: [] });
    expect(await pedir("GET", url)).toMatchObject({ datos: deLaRama });
    expect(await pedir("GET", url, admin)).toMatchObject({ estado: 200, datos: [] });
    expect(await pedir("GET", `/jornadas/${randomUUID()}/centros`)).toMatchObject({ estado: 200, datos: [] });
    expect(await pedir("GET", "/jornadas/x/centros")).toMatchObject({ estado: 400 });
  });

  it("RP-01: sin sesión no hay nada", async () => {
    for (const url of ["/jornadas/detectadas", `/jornadas/${randomUUID()}/centros`]) {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    }
  });
});
