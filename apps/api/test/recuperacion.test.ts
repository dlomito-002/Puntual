import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { Logger } from "@nestjs/common";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Contrasenas } from "../src/autenticacion/contrasenas.js";
import { CredencialCambiada, CuentasRepositorio } from "../src/autenticacion/cuentas.repositorio.js";
import { Cartero } from "../src/correo/cartero.js";
import type { MensajeCorreo, TransporteCorreo } from "../src/correo/correo.js";
import { ASUNTO_VERIFICACION } from "../src/verificacion/correo-verificacion.js";
import { asignarPerfil, crearEquipo, NOMBRE_COOKIE_SESION, conectarSuperusuario, levantarApp } from "./apoyo.js";

const CONTRASENA = "una-clave-larga-1";
const NUEVA = "otra-clave-larga-2";
const URL_APP = "https://app.carrousel.test";
const REMITENTE = "no-responder@carrousel.test";
const nuevoEmail = (): string => `recupera-${randomUUID().slice(0, 8)}@ejemplo.test`;

interface RespuestaInyectada {
  statusCode: number;
  json: () => unknown;
  cookies: { name: string; value: string; maxAge?: number }[];
}

/** Transporte de pruebas: guarda los mensajes en lugar de enviarlos. */
class BuzonMemoria implements TransporteCorreo {
  mensajes: MensajeCorreo[] = [];
  fallar = false;

  enviar(mensaje: MensajeCorreo): Promise<void> {
    if (this.fallar) {
      // Como nodemailer: el texto del error suele llevar la dirección.
      return Promise.reject(Object.assign(new Error(`550 buzón no disponible <${mensaje.para}>`), { code: "EENVELOPE" }));
    }
    this.mensajes = [...this.mensajes, mensaje];
    return Promise.resolve();
  }

  /** Sin el que se envía al registrarse, que se prueba aparte. */
  para(email: string): MensajeCorreo[] {
    return this.mensajes.filter((m) => m.para === email && m.asunto !== ASUNTO_VERIFICACION);
  }
}

/** Extrae el token del enlace (va en el fragmento: no llega al servidor web ni al Referer). */
function tokenDe(mensaje: MensajeCorreo | undefined): string {
  const enlace = new RegExp(`${URL_APP}/restablecer-contrasena#token=([A-Za-z0-9_-]+)`).exec(mensaje?.texto ?? "");
  if (!enlace?.[1]) {
    throw new Error("el correo no lleva el enlace de recuperación");
  }
  return enlace[1];
}

describe("Recuperación de contraseña por correo (A3)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  const buzon = new BuzonMemoria();

  beforeAll(async () => {
    app = await levantarApp({ intentosFallidosPorCuenta: 2 }, { transporteCorreo: buzon });
    su = await conectarSuperusuario();
  });

  beforeEach(() => {
    buzon.fallar = false;
  });

  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const post = (url: string, payload: unknown, cookie?: string) =>
    app.inject({ method: "POST", url, payload: payload as object, headers: cookie ? { cookie } : {} }) as Promise<RespuestaInyectada>;
  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} }) as Promise<RespuestaInyectada>;

  const enviados = () => app.get(Cartero).vaciar();

  async function registrar(email = nuevoEmail()): Promise<{ email: string; cookie: string }> {
    const r = await post("/auth/registro", { email, contrasena: CONTRASENA, nombre: "Ana Pérez" });
    const c = r.cookies.find((x) => x.name === NOMBRE_COOKIE_SESION);
    return { email, cookie: `${c?.name}=${c?.value}` };
  }

  async function pedirEnlace(email: string): Promise<RespuestaInyectada> {
    const r = await post("/auth/recuperacion", { email });
    await enviados();
    return r;
  }

  async function tokenPara(email: string): Promise<string> {
    await pedirEnlace(email);
    return tokenDe(buzon.para(email).findLast((m) => m.texto.includes("#token=")));
  }

  const confirmar = (token: string, contrasena = NUEVA) =>
    post("/auth/recuperacion/confirmar", { token, contrasena });

  describe("A3: pedir el enlace", () => {
    it("A3: envía un enlace de un solo uso al correo de la cuenta", async () => {
      const { email } = await registrar();

      const r = await pedirEnlace(email);

      expect(r.statusCode).toBe(202);
      expect(r.json()).toEqual({ ok: true, datos: { enviado: true } });
      const [mensaje] = buzon.para(email);
      expect(mensaje).toMatchObject({ de: REMITENTE, para: email });
      expect(mensaje?.asunto).toMatch(/contraseña/i);
      expect(mensaje?.texto).toContain("60 minutos");
      expect(tokenDe(mensaje)).toHaveLength(43);
    });

    it("A3: no incluye el nombre de la cuenta (lo eligió quien registró el correo)", async () => {
      const { email } = await registrar();
      await pedirEnlace(email);
      expect(buzon.para(email)[0]?.texto).not.toContain("Ana");
    });

    it("A3: responde lo mismo si el correo no existe, sin enviar nada", async () => {
      const email = nuevoEmail();

      const r = await pedirEnlace(email);

      expect(r.statusCode).toBe(202);
      expect(r.json()).toEqual({ ok: true, datos: { enviado: true } });
      expect(buzon.para(email)).toEqual([]);
    });

    it("A3: normaliza el correo pedido", async () => {
      const { email } = await registrar();
      await pedirEnlace(`  ${email.toUpperCase()} `);
      expect(buzon.para(email)).toHaveLength(1);
    });

    it("RNF-07: un correo inválido o campos de más son 400", async () => {
      expect((await post("/auth/recuperacion", { email: "no-es-correo" })).statusCode).toBe(400);
      expect((await post("/auth/recuperacion", { email: nuevoEmail(), extra: 1 })).statusCode).toBe(400);
    });

    it("A3: tras 3 enlaces en 15 minutos deja de enviar a ese correo, sin revelarlo", async () => {
      const { email } = await registrar();
      for (let i = 0; i < 3; i += 1) {
        await pedirEnlace(email);
      }

      const r = await pedirEnlace(email);

      expect(r.statusCode).toBe(202);
      expect(buzon.para(email)).toHaveLength(3);
    });

    it("A3: si el correo no sale, responde igual y el fallo queda en el registro", async () => {
      const { email } = await registrar();
      buzon.fallar = true;
      const registro = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);

      const r = await pedirEnlace(email);

      expect(r.statusCode).toBe(202);
      expect(buzon.para(email)).toEqual([]);
      expect(registro).toHaveBeenCalledWith(expect.stringContaining("EENVELOPE"));
      const registrado = registro.mock.calls.flat().join(" ");
      expect(registrado).not.toContain(email);
      expect(registrado).not.toContain("token");
      registro.mockRestore();
    });
  });

  describe("A3: fijar la nueva contraseña", () => {
    it("A3: cambia la contraseña con el enlace y la anterior deja de valer", async () => {
      const { email } = await registrar();
      const token = await tokenPara(email);

      const r = await confirmar(token);

      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({ ok: true, datos: { restablecida: true } });
      expect((await post("/auth/login", { email, contrasena: NUEVA })).statusCode).toBe(200);
      expect((await post("/auth/login", { email, contrasena: CONTRASENA })).statusCode).toBe(401);
    });

    it("A3: cierra todas las sesiones, también las de quien registró antes ese correo", async () => {
      const { email, cookie } = await registrar();
      const token = await tokenPara(email);

      const r = await confirmar(token);

      expect((await get("/auth/estado", cookie)).json()).toEqual({ ok: true, datos: { estado: "sin_sesion" } });
      expect(r.cookies.find((c) => c.name === NOMBRE_COOKIE_SESION)?.maxAge).toBe(0);
    });

    it("A3: marca el correo como verificado", async () => {
      const { email } = await registrar();
      await confirmar(await tokenPara(email));
      const { rows } = await su.query("SELECT email_verificado_en IS NOT NULL AS v FROM cuenta WHERE email = $1", [email]);
      expect(rows[0]).toEqual({ v: true });
    });

    it("A3: el enlace solo sirve una vez", async () => {
      const { email } = await registrar();
      const token = await tokenPara(email);
      await confirmar(token);

      const r = await confirmar(token, "tercera-clave-larga");

      expect(r.statusCode).toBe(400);
      expect(r.json()).toMatchObject({ ok: false, error: { codigo: "ENLACE_INVALIDO" } });
    });

    it("A3: pedir otro enlace no anula el anterior (un tercero no puede anular el de la víctima)", async () => {
      const { email } = await registrar();
      const primero = await tokenPara(email);
      await tokenPara(email);

      expect((await confirmar(primero)).statusCode).toBe(200);
    });

    it("A3: avisa al correo de la cuenta de que la contraseña cambió", async () => {
      const { email } = await registrar();
      await confirmar(await tokenPara(email));
      await enviados();

      const aviso = buzon.para(email).at(-1);
      expect(aviso).toMatchObject({ de: REMITENTE, asunto: "Tu contraseña de Carrousel cambió" });
      expect(aviso?.texto).not.toContain("#token=");
    });

    it("A3: un cambio de contraseña en curso no sobrevive a la recuperación", async () => {
      const { email, cookie } = await registrar();
      const { rows } = await su.query<{ id: string }>("SELECT id FROM cuenta WHERE email = $1", [email]);
      const equipo = await crearEquipo(su);
      await asignarPerfil(su, rows[0]?.id ?? "", { empresa: equipo.empresa, centro: equipo.rama, rol: "empleado", email });
      const entrada = await post("/auth/login", { email, contrasena: CONTRASENA }, cookie);
      const sesion = `${NOMBRE_COOKIE_SESION}=${entrada.cookies.find((c) => c.name === NOMBRE_COOKIE_SESION)?.value}`;
      const token = await tokenPara(email);
      // La recuperación ocurre justo después de verificar la contraseña actual.
      const contrasenas = app.get(Contrasenas);
      const verificar = contrasenas.verificar.bind(contrasenas);
      vi.spyOn(contrasenas, "verificar").mockImplementationOnce(async (hash, contrasena) => {
        const valida = await verificar(hash, contrasena);
        await confirmar(token);
        return valida;
      });

      const r = await post("/auth/contrasena", { actual: CONTRASENA, nueva: "clave-del-intruso-9" }, sesion);

      expect(r.statusCode).toBe(401);
      expect(r.json()).toMatchObject({ error: { codigo: "SESION_INVALIDA" } });
      expect((await post("/auth/login", { email, contrasena: "clave-del-intruso-9" })).statusCode).toBe(401);
      expect((await post("/auth/login", { email, contrasena: NUEVA })).statusCode).toBe(200);
    });

    it("A1: no crea la sesión si la contraseña cambió después de verificarla", async () => {
      const { email } = await registrar();
      const { rows } = await su.query<{ id: string; contrasena_hash: string }>(
        "SELECT id, contrasena_hash FROM cuenta WHERE email = $1",
        [email],
      );
      const cuenta = rows[0];
      await confirmar(await tokenPara(email));

      await expect(
        app.get(CuentasRepositorio).iniciarSesion(randomBytes(32), cuenta?.id ?? "", 1, cuenta?.contrasena_hash ?? ""),
      ).rejects.toBeInstanceOf(CredencialCambiada);
    });

    it("A3: un token desconocido es ENLACE_INVALIDO", async () => {
      const r = await confirmar(randomBytes(32).toString("base64url"));
      expect(r.json()).toMatchObject({ ok: false, error: { codigo: "ENLACE_INVALIDO" } });
    });

    it("RNF-07: un token mal formado o una contraseña corta son 400 y no gastan el enlace", async () => {
      const { email } = await registrar();
      const token = await tokenPara(email);

      expect((await confirmar("corto")).json()).toMatchObject({ error: { codigo: "SOLICITUD_INVALIDA" } });
      expect((await confirmar(token, "corta")).json()).toMatchObject({ error: { codigo: "SOLICITUD_INVALIDA" } });
      expect((await confirmar(token)).statusCode).toBe(200);
    });

    it("A1: restablecer la contraseña levanta el bloqueo por intentos fallidos", async () => {
      const { email } = await registrar();
      await post("/auth/login", { email, contrasena: "mala-clave-1" });
      await post("/auth/login", { email, contrasena: "mala-clave-2" });
      expect((await post("/auth/login", { email, contrasena: CONTRASENA })).statusCode).toBe(429);

      await confirmar(await tokenPara(email));

      expect((await post("/auth/login", { email, contrasena: NUEVA })).statusCode).toBe(200);
    });
  });
});
