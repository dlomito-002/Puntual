import { randomBytes, randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { INVITACIONES_POR_ADMIN } from "../src/autenticacion/limitador-intentos.js";
import { Cartero } from "../src/correo/cartero.js";
import type { MensajeCorreo } from "../src/correo/correo.js";
import { ASUNTO_VERIFICACION } from "../src/verificacion/correo-verificacion.js";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, hacerSuperadmin, levantarApp, NOMBRE_COOKIE_SESION } from "./apoyo.js";

const CONTRASENA = "una-clave-larga-1";
const NUEVA = "otra-clave-larga-2";
const nuevoEmail = (): string => `invitada-${randomUUID().slice(0, 8)}@ejemplo.test`;

interface RespuestaInyectada {
  statusCode: number;
  json: () => unknown;
  cookies: { name: string; value: string }[];
}

describe("Invitar usuarios (C3)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let admin: string;
  let empleado: string;
  let correos: MensajeCorreo[] = [];
  let smtpCaido = false;

  beforeAll(async () => {
    app = await levantarApp(
      {},
      {
        transporteCorreo: {
          enviar: (mensaje) => {
            if (smtpCaido) {
              return Promise.reject(new Error("sin conexión"));
            }
            // Sin el que se envía al registrarse, que se prueba aparte.
            correos = mensaje.asunto === ASUNTO_VERIFICACION ? correos : [...correos, mensaje];
            return Promise.resolve();
          },
        },
      },
    );
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    admin = await crearSesion(su, equipo.admin);
    empleado = await crearSesion(su, equipo.empleado);
    correos = [];
    smtpCaido = false;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const pedir = (method: "GET" | "POST" | "DELETE", url: string, cookie?: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload ? { payload } : {}),
    }) as Promise<RespuestaInyectada>;
  const invitar = (cambios: object = {}, cookie = admin) =>
    pedir("POST", "/invitaciones", cookie, {
      email: nuevoEmail(),
      nombre: "Iván",
      rol: "empleado",
      centroCostoId: equipo.rama,
      ...cambios,
    });
  const tokenDe = (mensaje: MensajeCorreo | undefined): string =>
    /https:\/\/app\.carrousel\.test\/invitacion#token=([\w-]{43})\n/.exec(mensaje?.texto ?? "")?.[1] ?? "";
  const consultar = (token: string) => pedir("POST", "/auth/invitacion/consultar", undefined, { token });
  const aceptar = (token: string, contrasena?: string, cookie?: string) =>
    pedir("POST", "/auth/invitacion/aceptar", cookie, { token, ...(contrasena ? { contrasena } : {}) });
  const login = (email: string, contrasena: string) => pedir("POST", "/auth/login", undefined, { email, contrasena });
  const cookieDe = (r: RespuestaInyectada) => {
    const c = r.cookies.find((x) => x.name === NOMBRE_COOKIE_SESION);
    return `${NOMBRE_COOKIE_SESION}=${c?.value ?? ""}`;
  };
  const codigo = (r: RespuestaInyectada) => [r.statusCode, (r.json() as { error?: { codigo: string } }).error?.codigo];
  const filas = async (email: string) =>
    (
      await su.query(
        "SELECT (SELECT count(*)::int FROM cuenta WHERE email = $1) AS cuentas, (SELECT count(*)::int FROM invitacion WHERE email = $1) AS invitaciones",
        [email],
      )
    ).rows[0];

  describe("El admin", () => {
    it("C3: invita, y la persona entra directa con su perfil al aceptar", async () => {
      const email = nuevoEmail();
      const r = await invitar({ email: ` ${email.toUpperCase()} `, rol: "admin" });
      expect(r.statusCode).toBe(201);
      expect(correos).toHaveLength(1);
      expect(correos[0]).toMatchObject({ para: email, asunto: "Te invitaron a Carrousel" });
      expect(correos[0]?.texto).toContain("Empresa API te invitó");
      expect(correos[0]?.texto).toContain("3 días");
      expect(correos[0]?.texto).not.toContain("Iván");

      const token = tokenDe(correos[0]);
      expect((await consultar(token)).json()).toEqual({
        ok: true,
        datos: { empresa: "Empresa API", email, nombre: "Iván", rol: "admin", requiereContrasena: true },
      });
      const aceptada = await aceptar(token, CONTRASENA);
      expect(aceptada.json()).toEqual({ ok: true, datos: { estado: "activo", rol: "admin" } });
      expect((await pedir("GET", "/yo", cookieDe(aceptada))).json()).toMatchObject({
        datos: { email, nombreCompleto: "Iván", rol: "admin", centroCostoId: equipo.rama },
      });
      expect((await login(email, CONTRASENA)).statusCode).toBe(200);
    });

    it("C3: solo un super admin puede invitar a otro", async () => {
      expect(codigo(await invitar({ rol: "superadmin" }))).toEqual([403, "SIN_PERMISO"]);
      expect(correos).toHaveLength(0);
      await hacerSuperadmin(su, equipo.admin);
      const cookie = await crearSesion(su, equipo.admin);
      expect((await invitar({ rol: "superadmin" }, cookie)).statusCode).toBe(201);
      const token = tokenDe(correos[0]);
      expect((await consultar(token)).json()).toMatchObject({ datos: { rol: "superadmin" } });
      expect((await aceptar(token, CONTRASENA)).json()).toEqual({ ok: true, datos: { estado: "activo", rol: "superadmin" } });
    });

    it("C3: si el correo no sale lo dice y no deja ni invitación ni cuenta", async () => {
      vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      const email = nuevoEmail();
      smtpCaido = true;
      for (let i = 0; i < 4; i += 1) {
        expect(codigo(await invitar({ email }))).toEqual([502, "CORREO_NO_ENVIADO"]);
      }
      expect(await filas(email)).toEqual({ cuentas: 0, invitaciones: 0 });
      smtpCaido = false;
      expect((await invitar({ email })).statusCode).toBe(201);
    });

    it("C3: los errores son legibles y distinguibles", async () => {
      const otro = await crearEquipo(su);
      const { rows } = await su.query<{ email: string }>("SELECT email FROM perfil WHERE id = $1", [equipo.empleado]);
      expect(codigo(await invitar({ centroCostoId: otro.raiz }))).toEqual([403, "CENTRO_NO_PERMITIDO"]);
      expect(codigo(await invitar({ email: rows[0]?.email }))).toEqual([409, "PERFIL_EXISTENTE"]);
      expect(codigo(await invitar({}, empleado))).toEqual([403, "SIN_PERMISO"]);
      expect((await pedir("POST", "/invitaciones", undefined, {})).statusCode).toBe(401);
      expect(correos).toEqual([]);
    });

    it.each([
      { email: "ana\u0000@ejemplo.test" },
      { email: "ana\u200b@ejemplo.test" },
      { rol: "dueño" },
      { nombre: "  " },
      { centroCostoId: "1" },
      { empresaId: randomUUID() },
    ])("C3 / RNF-07: rechaza %o", async (cambios) => {
      expect(codigo(await invitar(cambios))).toEqual([400, "SOLICITUD_INVALIDA"]);
    });

    it("C3: ve las pendientes de su alcance y anula una", async () => {
      const email = nuevoEmail();
      await invitar({ email });
      const token = tokenDe(correos[0]);
      const { datos } = (await pedir("GET", "/invitaciones", admin)).json() as { datos: { id: string }[] };
      expect(datos).toEqual([
        {
          id: expect.any(String),
          email,
          nombre: "Iván",
          rol: "empleado",
          centroCostoId: equipo.rama,
          expiraEn: expect.any(String),
          caducada: false,
        },
      ]);
      const url = `/invitaciones/${datos[0]?.id}`;
      const ajeno = await crearSesion(su, (await crearEquipo(su)).admin);
      expect(codigo(await pedir("DELETE", url, ajeno))).toEqual([404, "NO_ENCONTRADO"]);
      expect(codigo(await pedir("DELETE", url, empleado))).toEqual([403, "SIN_PERMISO"]);
      expect((await pedir("DELETE", url, admin)).statusCode).toBe(200);
      expect((await pedir("DELETE", "/invitaciones/x", admin)).statusCode).toBe(400);
      expect(codigo(await consultar(token))).toEqual([400, "ENLACE_INVALIDO"]);
      expect((await pedir("GET", "/invitaciones", empleado)).statusCode).toBe(403);
    });

    it("C3: como mucho 3 invitaciones seguidas al mismo correo, y un tope por admin", async () => {
      const email = nuevoEmail();
      const rafaga = await Promise.all(Array.from({ length: 8 }, () => invitar({ email })));
      expect(rafaga.filter((r) => r.statusCode === 201)).toHaveLength(3);
      expect(codigo(await invitar({ email }))).toEqual([429, "DEMASIADAS_INVITACIONES"]);
      for (let i = 3; i < INVITACIONES_POR_ADMIN; i += 1) {
        await invitar();
      }
      expect(correos).toHaveLength(INVITACIONES_POR_ADMIN);
      expect(codigo(await invitar())).toEqual([429, "DEMASIADAS_INVITACIONES"]);
    });

    it("RNF-08: tantear qué correos tienen perfil también gasta el tope del admin", async () => {
      const { rows } = await su.query<{ email: string }>("SELECT email FROM perfil WHERE id = $1", [equipo.empleado]);
      for (let i = 0; i < INVITACIONES_POR_ADMIN; i += 1) {
        expect((await invitar({ email: rows[0]?.email })).statusCode).toBe(409);
      }
      expect(codigo(await invitar())).toEqual([429, "DEMASIADAS_INVITACIONES"]);
    });

    it("C3: el selector de centros es su subárbol, con cada padre antes que sus hijos", async () => {
      const { datos } = (await pedir("GET", "/centros", admin)).json() as { datos: unknown[] };
      expect(datos).toEqual([
        { id: equipo.raiz, codigo: expect.any(String), nombre: "Centro", padreId: null },
        { id: equipo.rama, codigo: expect.any(String), nombre: "Centro", padreId: equipo.raiz },
      ]);
      expect((await pedir("GET", "/centros", empleado)).statusCode).toBe(403);
    });
  });

  describe("La persona invitada", () => {
    async function invitada(): Promise<{ email: string; token: string }> {
      const email = nuevoEmail();
      await invitar({ email });
      return { email, token: tokenDe(correos.findLast((c) => c.para === email)) };
    }
    const registrar = async (email: string) =>
      cookieDe(await pedir("POST", "/auth/registro", undefined, { email, contrasena: CONTRASENA, nombre: "Intruso" }));
    const verificar = (email: string) => su.query("UPDATE cuenta SET email_verificado_en = now() WHERE email = $1", [email]);

    it("C3: el enlace sirve una vez; uno desconocido o mal formado, ninguna", async () => {
      const { token } = await invitada();
      await aceptar(token, CONTRASENA);
      expect(codigo(await aceptar(token, CONTRASENA))).toEqual([400, "ENLACE_INVALIDO"]);
      expect(codigo(await aceptar(randomBytes(32).toString("base64url"), CONTRASENA))).toEqual([400, "ENLACE_INVALIDO"]);
      expect(codigo(await aceptar("corto", CONTRASENA))).toEqual([400, "SOLICITUD_INVALIDA"]);
      expect(codigo(await aceptar(token, "corta"))).toEqual([400, "SOLICITUD_INVALIDA"]);
    });

    it("C3: sin cuenta verificada necesita contraseña, y pedirla no gasta el enlace", async () => {
      const { token } = await invitada();
      expect(codigo(await aceptar(token))).toEqual([400, "CONTRASENA_REQUERIDA"]);
      expect((await aceptar(token, CONTRASENA)).statusCode).toBe(200);
    });

    it("RNF-08: expulsa a quien registró antes el correo, y avisa", async () => {
      const { email, token } = await invitada();
      const intruso = await registrar(email);
      const r = await aceptar(token, NUEVA);
      await app.get(Cartero).vaciar();
      expect(r.json()).toMatchObject({ datos: { estado: "activo", rol: "empleado" } });
      expect((await pedir("GET", "/auth/estado", intruso)).json()).toMatchObject({ datos: { estado: "sin_sesion" } });
      expect((await login(email, CONTRASENA)).statusCode).toBe(401);
      expect(correos.at(-1)).toMatchObject({ para: email, asunto: "Tu contraseña de Carrousel cambió" });
    });

    it("C3: con la cuenta ya verificada acepta sin contraseña y conserva la suya", async () => {
      const { email, token } = await invitada();
      const anterior = await registrar(email);
      await verificar(email);
      expect((await consultar(token)).json()).toMatchObject({ datos: { requiereContrasena: false } });
      const r = await aceptar(token, undefined, anterior);
      expect(r.json()).toMatchObject({ datos: { estado: "activo" } });
      expect((await login(email, CONTRASENA)).statusCode).toBe(200);
      expect((await pedir("GET", "/auth/estado", anterior)).json()).toMatchObject({ datos: { estado: "sin_sesion" } });
      expect(correos.filter((c) => c.para === email)).toHaveLength(1);
    });
  });
});
