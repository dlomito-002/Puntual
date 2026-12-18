import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CODIGOS_EMPRESA_FALLIDOS } from "../src/autenticacion/limitador-intentos.js";
import { SesionesRepositorio } from "../src/autenticacion/sesiones.repositorio.js";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp, NOMBRE_COOKIE_SESION } from "./apoyo.js";

const ID_INEXISTENTE = "00000000-0000-4000-8000-000000000009";

interface RespuestaInyectada {
  statusCode: number;
  json: () => unknown;
  cookies: { name: string; value: string }[];
}

describe("Altas con código de empresa (A4, C2)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let codigoEmpresa: string;
  let admin: string;
  let empleado: string;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    codigoEmpresa = await codigoDe(equipo.empresa);
    admin = await crearSesion(su, equipo.admin);
    empleado = await crearSesion(su, equipo.empleado);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const codigoDe = async (empresa: string): Promise<string> =>
    (await su.query<{ codigo: string }>("SELECT codigo FROM empresa WHERE id = $1", [empresa])).rows[0]?.codigo ?? "";
  const pedir = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload ? { payload } : {}),
    }) as Promise<RespuestaInyectada>;
  /** Se registra como cualquiera (A2), con el correo ya confirmado, y devuelve su cookie. */
  async function registrada(): Promise<{ email: string; cookie: string }> {
    const email = `alta-${randomUUID().slice(0, 8)}@ejemplo.test`;
    const r = await pedir("POST", "/auth/registro", undefined, { email, contrasena: "una-clave-larga-1", nombre: "Cuenta" });
    await su.query("UPDATE cuenta SET email_verificado_en = now() WHERE email = $1", [email]);
    return { email, cookie: `${NOMBRE_COOKIE_SESION}=${r.cookies.find((c) => c.name === NOMBRE_COOKIE_SESION)?.value ?? ""}` };
  }
  const solicitar = (cookie: string, cambios: object = {}) =>
    pedir("POST", "/auth/alta", cookie, { codigoEmpresa, nombre: "Ana Pérez", puesto: "Especialista", ...cambios });
  async function pendiente(): Promise<{ email: string; cookie: string; id: string }> {
    const persona = await registrada();
    const r = await solicitar(persona.cookie);
    return { ...persona, id: (r.json() as { datos: { id: string } }).datos.id };
  }
  const aprobar = (id: string, cuerpo: object = { centroCostoId: equipo.rama }, cookie = admin) =>
    pedir("POST", `/altas/${id}/aprobar`, cookie, cuerpo);
  const rechazar = (id: string, cuerpo: object = { motivo: "Falta tu apellido" }, cookie = admin) =>
    pedir("POST", `/altas/${id}/rechazar`, cookie, cuerpo);
  const codigo = (r: RespuestaInyectada) => [r.statusCode, (r.json() as { error?: { codigo: string } }).error?.codigo];
  const datos = (r: RespuestaInyectada) => (r.json() as { datos: unknown }).datos;

  describe("La persona sin perfil", () => {
    it("A4: solicita, ve su solicitud pendiente y, al aprobarse, entra con la misma sesión", async () => {
      const { cookie, email } = await registrada();
      const correo = { email, emailVerificado: true };
      expect(datos(await pedir("GET", "/auth/alta", cookie))).toEqual({ ...correo, solicitud: null });
      const r = await solicitar(cookie, { codigoEmpresa: ` ${codigoEmpresa.toLowerCase()} `, puesto: " Jardinera " });
      expect(r.statusCode).toBe(201);
      const solicitud = {
        id: expect.any(String),
        estado: "pendiente",
        nombre: "Ana Pérez",
        puesto: "Jardinera",
        motivoRechazo: null,
        creadaEn: expect.any(String),
      };
      expect(datos(r)).toEqual(solicitud);
      expect(datos(await pedir("GET", "/auth/alta", cookie))).toEqual({ ...correo, solicitud });

      expect((await aprobar((datos(r) as { id: string }).id)).statusCode).toBe(200);
      expect(datos(await pedir("GET", "/auth/estado", cookie))).toEqual({ estado: "activo", rol: "empleado" });
      expect(datos(await pedir("GET", "/yo", cookie))).toMatchObject({
        email,
        nombreCompleto: "Ana Pérez",
        rol: "empleado",
        centroCostoId: equipo.rama,
      });
    });

    it("A4: si la aprueban justo durante una petición, la sesión no se cierra", async () => {
      const { cookie, id } = await pendiente();
      const sesiones = app.get(SesionesRepositorio);
      const validar = sesiones.validar.bind(sesiones);
      vi.spyOn(sesiones, "validar").mockImplementationOnce(async (hash) => {
        const sesion = await validar(hash);
        await aprobar(id);
        return sesion;
      });
      expect(datos(await pedir("GET", "/auth/estado", cookie))).toEqual({ estado: "activo", rol: "empleado" });
      expect((await pedir("GET", "/yo", cookie)).statusCode).toBe(200);
    });

    it("A4: si la rechazan ve el motivo y puede volver a enviarla", async () => {
      const { cookie, id } = await pendiente();
      expect((await rechazar(id)).statusCode).toBe(200);
      expect(datos(await pedir("GET", "/auth/alta", cookie))).toMatchObject({
        solicitud: { estado: "rechazado", motivoRechazo: "Falta tu apellido" },
      });
      expect((await solicitar(cookie)).statusCode).toBe(201);
      expect(datos(await pedir("GET", "/auth/alta", cookie))).toMatchObject({
        solicitud: { estado: "pendiente", motivoRechazo: null },
      });
    });

    it("A4: un código que no vale da un error propio y, tras varios, se bloquea el tanteo", async () => {
      const { cookie } = await registrada();
      for (let i = 0; i < CODIGOS_EMPRESA_FALLIDOS; i += 1) {
        expect(codigo(await solicitar(cookie, { codigoEmpresa: `NO-${i}` }))).toEqual([400, "CODIGO_EMPRESA_INVALIDO"]);
      }
      expect(codigo(await solicitar(cookie))).toEqual([429, "DEMASIADAS_SOLICITUDES"]);
      expect((await solicitar((await registrada()).cookie)).statusCode).toBe(201);
    });

    it("A4: enviarla bien muchas veces no cuenta como tanteo", async () => {
      const { cookie } = await registrada();
      for (let i = 0; i <= CODIGOS_EMPRESA_FALLIDOS; i += 1) {
        expect((await solicitar(cookie)).statusCode).toBe(201);
      }
    });

    it("RNF-07: rechaza cuerpos inválidos, también con caracteres de control", async () => {
      const { cookie } = await registrada();
      for (const malo of [
        { puesto: " " },
        { puesto: "x".repeat(121) },
        { nombre: "Ana\u0000" },
        { puesto: "Jefa\u0000" },
        { codigoEmpresa: "A\u0000" },
        { rol: "admin" },
      ]) {
        expect(codigo(await solicitar(cookie, malo))).toEqual([400, "SOLICITUD_INVALIDA"]);
      }
    });

    it("RP-01: sin perfil solo llega al alta; el resto sigue cerrado", async () => {
      const { cookie } = await registrada();
      for (const url of ["/yo", "/altas", "/puestos", "/centros"]) {
        expect(codigo(await pedir("GET", url, cookie))).toEqual([403, "SIN_PERFIL"]);
      }
      expect(codigo(await pedir("GET", "/auth/alta"))).toEqual([401, "SIN_SESION"]);
      expect(codigo(await solicitar(`${NOMBRE_COOKIE_SESION}=${Buffer.alloc(32).toString("base64url")}`))).toEqual([
        401,
        "SESION_INVALIDA",
      ]);
    });

    it("RN-10 / RP-02: con perfil no puede solicitarla, y de baja sigue bloqueada", async () => {
      expect(codigo(await solicitar(empleado))).toEqual([409, "YA_TIENES_PERFIL"]);
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [equipo.empleado]);
      expect(codigo(await solicitar(empleado))).toEqual([403, "ACCESO_BLOQUEADO"]);
    });

    it("RNF-08: si la sesión se cierra entre el guard y la escritura, no solicita nada", async () => {
      const { cookie } = await registrada();
      const sesiones = app.get(SesionesRepositorio);
      const estadoDe = sesiones.estadoDe.bind(sesiones);
      vi.spyOn(sesiones, "estadoDe").mockImplementationOnce(async (id) => {
        const estado = await estadoDe(id);
        await su.query("DELETE FROM sesion WHERE usuario_id = $1", [id]);
        return estado;
      });
      expect(codigo(await solicitar(cookie))).toEqual([401, "SESION_INVALIDA"]);
    });
  });

  describe("El admin", () => {
    it("C2: ve las pendientes de su empresa, las más antiguas primero", async () => {
      const primera = await pendiente();
      const segunda = await pendiente();
      const lista = datos(await pedir("GET", "/altas", admin));
      expect(lista).toEqual([
        {
          id: primera.id,
          email: primera.email,
          nombre: "Ana Pérez",
          puesto: "Especialista",
          creadaEn: expect.any(String),
        },
        expect.objectContaining({ id: segunda.id }),
      ]);
      const ajeno = await crearSesion(su, (await crearEquipo(su)).admin);
      expect(datos(await pedir("GET", "/altas", ajeno))).toEqual([]);
      expect(codigo(await aprobar(primera.id, { centroCostoId: equipo.rama }, ajeno))).toEqual([403, "CENTRO_NO_PERMITIDO"]);
      expect(codigo(await rechazar(primera.id, undefined, ajeno))).toEqual([409, "ALTA_NO_PENDIENTE"]);
    });

    it("C2: puede asignar un puesto activo del catálogo", async () => {
      const puesto = async (nombre: string, activo: boolean) =>
        (
          await su.query<{ id: string }>("INSERT INTO puesto (empresa_id, nombre, activo) VALUES ($1, $2, $3) RETURNING id", [
            equipo.empresa,
            nombre,
            activo,
          ])
        ).rows[0]?.id;
      const bueno = await puesto("Vigilante", true);
      const retirado = await puesto("Antiguo", false);
      expect(datos(await pedir("GET", "/puestos", admin))).toEqual([{ id: bueno, nombre: "Vigilante" }]);

      const { id } = await pendiente();
      expect(codigo(await aprobar(id, { centroCostoId: equipo.rama, puestoId: retirado }))).toEqual([400, "PUESTO_INVALIDO"]);
      expect((await aprobar(id, { centroCostoId: equipo.rama, puestoId: bueno })).statusCode).toBe(200);
    });

    it("C2: los errores son legibles y distinguibles", async () => {
      const { id } = await pendiente();
      expect(codigo(await aprobar(id, { centroCostoId: ID_INEXISTENTE }))).toEqual([403, "CENTRO_NO_PERMITIDO"]);
      expect(codigo(await aprobar("no-es-un-id"))).toEqual([400, "SOLICITUD_INVALIDA"]);
      expect(codigo(await aprobar(id, { centroCostoId: equipo.rama, rol: "admin" }))).toEqual([400, "SOLICITUD_INVALIDA"]);
      for (const motivo of [" ", "x".repeat(501), "a\u0000"]) {
        expect(codigo(await rechazar(id, { motivo }))).toEqual([400, "SOLICITUD_INVALIDA"]);
      }
      expect((await rechazar(id, { motivo: "Dos\nlíneas" })).statusCode).toBe(200);
      expect(codigo(await rechazar(id))).toEqual([409, "ALTA_NO_PENDIENTE"]);
      expect(codigo(await aprobar(ID_INEXISTENTE))).toEqual([409, "ALTA_NO_PENDIENTE"]);
    });

    it("RN-07: un empleado no ve ni resuelve altas", async () => {
      const { id } = await pendiente();
      for (const r of [
        await pedir("GET", "/altas", empleado),
        await pedir("GET", "/puestos", empleado),
        await aprobar(id, undefined, empleado),
        await rechazar(id, undefined, empleado),
      ]) {
        expect(codigo(r)).toEqual([403, "SIN_PERMISO"]);
      }
    });
  });
});
