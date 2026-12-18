import { randomBytes, randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Cartero } from "../src/correo/cartero.js";
import type { MensajeCorreo } from "../src/correo/correo.js";
import { conectarSuperusuario, crearEquipo, crearSesion, levantarApp, NOMBRE_COOKIE_SESION } from "./apoyo.js";

interface RespuestaInyectada {
  statusCode: number;
  json: () => unknown;
  cookies: { name: string; value: string }[];
}

describe("Confirmar el correo (A2, A4)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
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
            correos = [...correos, mensaje];
            return Promise.resolve();
          },
        },
      },
    );
    su = await conectarSuperusuario();
  });
  beforeEach(() => {
    correos = [];
    smtpCaido = false;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const pedir = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload ? { payload } : {}),
    }) as Promise<RespuestaInyectada>;
  async function registrada(): Promise<{ email: string; cookie: string }> {
    const email = `verifica-${randomUUID().slice(0, 8)}@ejemplo.test`;
    const r = await pedir("POST", "/auth/registro", undefined, { email, contrasena: "una-clave-larga-1", nombre: "Intruso" });
    await app.get(Cartero).vaciar();
    return { email, cookie: `${NOMBRE_COOKIE_SESION}=${r.cookies.find((c) => c.name === NOMBRE_COOKIE_SESION)?.value ?? ""}` };
  }
  const tokenPara = (email: string): string =>
    /https:\/\/app\.carrousel\.test\/confirmar-correo#token=([\w-]{43})\n/.exec(
      correos.findLast((c) => c.para === email)?.texto ?? "",
    )?.[1] ?? "";
  const reenviar = (cookie?: string) => pedir("POST", "/auth/correo/enlace", cookie);
  const confirmar = (token: string, cookie?: string) => pedir("POST", "/auth/correo/confirmar", cookie, { token });
  const codigo = (r: RespuestaInyectada) => [r.statusCode, (r.json() as { error?: { codigo: string } }).error?.codigo];
  const datos = (r: RespuestaInyectada) => (r.json() as { datos: unknown }).datos;

  it("A2 / A4: el registro envía el enlace; al abrirlo con la sesión, ya puede solicitar el alta", async () => {
    const { email, cookie } = await registrada();
    expect(correos).toHaveLength(1);
    expect(correos[0]).toMatchObject({ para: email, asunto: "Confirma tu correo de Carrousel" });
    expect(correos[0]?.texto).toContain("24 horas");
    expect(correos[0]?.texto).not.toContain("Intruso");
    expect(datos(await pedir("GET", "/auth/alta", cookie))).toEqual({ email, emailVerificado: false, solicitud: null });

    const { empresa } = await crearEquipo(su);
    const { rows } = await su.query<{ codigo: string }>("SELECT codigo FROM empresa WHERE id = $1", [empresa]);
    const solicitud = { codigoEmpresa: rows[0]?.codigo, nombre: "Ana", puesto: "Especialista" };
    // Más intentos que el tope de códigos erróneos: no cuentan como tanteo.
    for (let i = 0; i < 11; i += 1) {
      expect(codigo(await pedir("POST", "/auth/alta", cookie, solicitud))).toEqual([403, "CORREO_SIN_CONFIRMAR"]);
    }
    expect(datos(await confirmar(tokenPara(email), cookie))).toEqual({ confirmado: true });
    expect(datos(await pedir("GET", "/auth/alta", cookie))).toMatchObject({ emailVerificado: true });
    expect((await pedir("POST", "/auth/alta", cookie, solicitud)).statusCode).toBe(201);
  });

  it("RNF-08: sin sesión, con la de otra cuenta o con un token malo no confirma nada", async () => {
    const intruso = await registrada();
    const otra = await registrada();
    const token = tokenPara(intruso.email);
    expect(codigo(await confirmar(token))).toEqual([401, "SIN_SESION"]);
    expect(codigo(await confirmar(token, otra.cookie))).toEqual([400, "ENLACE_INVALIDO"]);
    expect(codigo(await confirmar(randomBytes(32).toString("base64url"), intruso.cookie))).toEqual([400, "ENLACE_INVALIDO"]);
    expect(codigo(await confirmar("corto", intruso.cookie))).toEqual([400, "SOLICITUD_INVALIDA"]);
    expect(datos(await pedir("GET", "/auth/alta", intruso.cookie))).toMatchObject({ emailVerificado: false });
  });

  it("A2: puede pedir otro enlace, hasta 5 al día contando el del registro", async () => {
    const { email, cookie } = await registrada();
    const rafaga = await Promise.all(Array.from({ length: 5 }, () => reenviar(cookie)));
    expect(rafaga.map((r) => r.statusCode).sort()).toEqual([200, 200, 200, 200, 429]);
    expect(correos.filter((c) => c.para === email)).toHaveLength(5);
    expect((await confirmar(tokenPara(email), cookie)).statusCode).toBe(200);
  });

  it("A2: si el correo no sale lo dice, y no gasta el tope", async () => {
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const { email, cookie } = await registrada();
    smtpCaido = true;
    for (let i = 0; i < 6; i += 1) {
      expect(codigo(await reenviar(cookie))).toEqual([502, "ENLACE_NO_ENVIADO"]);
    }
    smtpCaido = false;
    expect(datos(await reenviar(cookie))).toEqual({ estado: "enviado" });
    expect(tokenPara(email)).not.toBe("");
  });

  it("A2: registrarse no falla aunque el correo no salga", async () => {
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    smtpCaido = true;
    const { cookie } = await registrada();
    expect(datos(await pedir("GET", "/auth/estado", cookie))).toEqual({ estado: "sin_perfil" });
  });

  it("A2: con el correo ya confirmado no envía más", async () => {
    const { email, cookie } = await registrada();
    await confirmar(tokenPara(email), cookie);
    for (let i = 0; i < 6; i += 1) {
      expect(datos(await reenviar(cookie))).toEqual({ estado: "ya_confirmado" });
    }
    expect(correos).toHaveLength(1);
  });

  it("RP-02: una persona de baja sigue bloqueada", async () => {
    const { empleado } = await crearEquipo(su);
    const cookie = await crearSesion(su, empleado);
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [empleado]);
    expect(codigo(await reenviar(cookie))).toEqual([403, "ACCESO_BLOQUEADO"]);
  });
});
