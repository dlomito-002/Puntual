import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, hacerSuperadmin, levantarApp } from "./apoyo.js";
import { crearJornada, crearParqueDe, el } from "./jornada-de-prueba.js";

interface Persona {
  id: string;
  rol: string;
  activo: boolean;
  jornadaAbierta: boolean;
  centro: { id: string };
}

describe("Personas de la empresa (C9)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let superadmin: string;

  beforeAll(async () => {
    app = await levantarApp();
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

  const pedir = async <D = unknown>(method: "GET" | "PATCH", url: string, cookie: string, payload?: object) => {
    const r = await app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
    const { datos, error } = r.json<{ datos?: D; error?: { codigo: string } }>();
    return { estado: r.statusCode, datos, codigo: error?.codigo };
  };
  const listar = async (cookie = superadmin) => (await pedir<Persona[]>("GET", "/personas", cookie)).datos ?? [];
  const cambiar = (persona: string, cambios: object, cookie = superadmin) =>
    pedir<Persona>("PATCH", `/personas/${persona}`, cookie, cambios);
  const estadoDe = (cookie: string) => pedir<{ estado: string }>("GET", "/auth/estado", cookie);

  it("el super admin ve a toda su empresa, también a quien está de baja, y a nadie de otra", async () => {
    await crearEquipo(su);
    await su.query("UPDATE perfil SET activo = false, nombre_completo = 'Zoe' WHERE id = $1", [equipo.empleado]);
    const { rows } = await su.query<{ email: string }>("SELECT email FROM perfil WHERE id = $1", [equipo.empleado]);
    const personas = await listar();
    expect(personas.map(({ id }) => id)).toEqual([equipo.admin, equipo.empleado]);
    expect(personas[1]).toEqual({
      id: equipo.empleado,
      nombre: "Zoe",
      email: rows[0]?.email,
      rol: "empleado",
      centro: { id: equipo.rama, codigo: expect.any(String) as string, nombre: "Centro" },
      activo: false,
      jornadaAbierta: false,
    });
  });

  it("dice quién tiene una jornada abierta: de baja ya no podría marcar la salida", async () => {
    const parque = await crearParqueDe(su, equipo);
    await crearJornada(su, parque, el(14, "08:00"), el(14, "17:00"), { de: equipo, persona: equipo.admin });
    await crearJornada(su, parque, el(14, "08:00"), null, { de: equipo });
    expect((await listar()).filter(({ jornadaAbierta }) => jornadaAbierta).map(({ id }) => id)).toEqual([equipo.empleado]);
  });

  it("cambia solo lo que se envía y devuelve cómo queda", async () => {
    // Va la primera en la lista: la respuesta tiene que ser la de quien cambió.
    await su.query("UPDATE perfil SET nombre_completo = 'Aa' WHERE id = $1", [equipo.admin]);
    expect(await cambiar(equipo.empleado, { rol: "admin" })).toMatchObject({
      estado: 200,
      datos: { id: equipo.empleado, rol: "admin", centro: { id: equipo.rama }, activo: true },
    });
    expect((await cambiar(equipo.empleado, { centroCostoId: equipo.raiz, activo: false })).datos).toMatchObject({
      rol: "admin",
      centro: { id: equipo.raiz },
      activo: false,
    });
    expect((await cambiar(equipo.empleado, {})).datos).toMatchObject({ rol: "admin", centro: { id: equipo.raiz }, activo: false });
  });

  it.each([
    ["de rol", () => ({ rol: "admin" })],
    ["de centro", (x: Equipo) => ({ centroCostoId: x.raiz })],
  ])("RP-03: al cambiarla %s, su sesión anterior deja de valer en la siguiente petición", async (_caso, cambios) => {
    const suya = await crearSesion(su, equipo.empleado);
    expect((await pedir("GET", "/yo", suya)).estado).toBe(200);
    await cambiar(equipo.empleado, cambios(equipo));
    expect(await pedir("GET", "/yo", suya)).toMatchObject({ estado: 401, codigo: "SESION_OBSOLETA" });
  });

  it("RP-02 / RN-08: de baja pierde el acceso al momento, y al reactivarla tiene que volver a iniciar sesión", async () => {
    const suya = await crearSesion(su, equipo.empleado);
    await cambiar(equipo.empleado, { activo: false });
    expect(await pedir("GET", "/yo", suya)).toMatchObject({ estado: 403, codigo: "ACCESO_BLOQUEADO" });
    expect((await estadoDe(suya)).datos).toEqual({ estado: "perfil_inactivo" });
    await cambiar(equipo.empleado, { activo: true });
    expect((await estadoDe(suya)).datos).toEqual({ estado: "sin_sesion" });
    expect((await estadoDe(await crearSesion(su, equipo.empleado))).datos).toEqual({ estado: "activo", rol: "empleado" });
  });

  it("RP-01: ni un empleado ni un admin las ven ni las cambian", async () => {
    const admin = (await crearEquipo(su)).admin;
    for (const persona of [equipo.empleado, admin]) {
      const cookie = await crearSesion(su, persona);
      expect(await pedir("GET", "/personas", cookie)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
      expect(await cambiar(equipo.empleado, { activo: false }, cookie)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
    }
  });

  it("explica por qué no se puede: la propia, la de otra empresa y un centro ajeno", async () => {
    const ajeno = await crearEquipo(su);
    expect(await cambiar(equipo.admin, { activo: false })).toMatchObject({ estado: 403, codigo: "PERSONA_PROPIA" });
    for (const persona of [ajeno.empleado, randomUUID()]) {
      expect(await cambiar(persona, { activo: false })).toMatchObject({ estado: 404, codigo: "NO_ENCONTRADO" });
    }
    expect(await cambiar(equipo.empleado, { centroCostoId: ajeno.raiz })).toMatchObject({ estado: 403, codigo: "CENTRO_NO_PERMITIDO" });
  });

  it.each([
    ["un rol que no existe", { rol: "dueño" }],
    ["un centro que no es un id", { centroCostoId: "rama" }],
    ["un valor vacío", { activo: null }],
    ["campos que no se cambian aquí", { activo: false, email: "otro@ejemplo.test" }],
  ])("rechaza %s", async (_caso, cambios) => {
    expect(await cambiar(equipo.empleado, cambios)).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
    expect((await listar()).find(({ id }) => id === equipo.empleado)).toMatchObject({ rol: "empleado", activo: true });
  });

  it("rechaza un identificador que no lo es", async () => {
    expect(await cambiar("ana", { activo: false })).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
  });
});
