import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Cartero } from "../src/correo/cartero.js";
import type { MensajeCorreo } from "../src/correo/correo.js";
import { nombreCookieGoogle } from "../src/google/acceso-en-curso.js";
import { ErrorGoogle, type IdentidadGoogle, type ProveedorGoogle } from "../src/google/proveedor.js";
import { ASUNTO_VERIFICACION } from "../src/verificacion/correo-verificacion.js";
import { NOMBRE_COOKIE_SESION, asignarPerfil, conectarSuperusuario, crearEquipo, levantarApp } from "./apoyo.js";

const NOMBRE_COOKIE_GOOGLE = nombreCookieGoogle(true);
const WEB = "https://app.carrousel.test";
const MOVIL = "https://app.carrousel.test/abrir";
const URL_GOOGLE = "https://google.test/autorizar";
const CONTRASENA = "una-clave-larga-1";
const nuevaIdentidad = (cambios: Partial<IdentidadGoogle> = {}): IdentidadGoogle => ({
  sujeto: randomUUID(),
  email: `google-${randomUUID().slice(0, 8)}@ejemplo.test`,
  nombre: "Gina",
  autoritativo: true,
  ...cambios,
});

interface RespuestaInyectada {
  statusCode: number;
  json: () => unknown;
  headers: Record<string, unknown>;
  cookies: { name: string; value: string; httpOnly?: boolean; secure?: boolean; sameSite?: string; maxAge?: number }[];
}

describe("Entrar con Google (A1, RNF-08)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let identidad: IdentidadGoogle;
  let fallo: Error | null = null;
  let correos: MensajeCorreo[] = [];
  const terminar = vi.fn<ProveedorGoogle["terminar"]>(() => (fallo ? Promise.reject(fallo) : Promise.resolve(identidad)));
  const empezar = vi.fn<ProveedorGoogle["empezar"]>(() =>
    Promise.resolve({ url: URL_GOOGLE, secretos: { estado: "e", nonce: "n", verificador: "v" } }),
  );

  beforeAll(async () => {
    app = await levantarApp(
      { urlAppMovil: MOVIL },
      {
        proveedorGoogle: { empezar, terminar },
        transporteCorreo: {
          enviar: (mensaje) => {
            // Sin el que se envía al registrarse, que se prueba aparte.
            correos = mensaje.asunto === ASUNTO_VERIFICACION ? correos : [...correos, mensaje];
            return Promise.resolve();
          },
        },
      },
    );
    su = await conectarSuperusuario();
  });

  beforeEach(() => {
    identidad = nuevaIdentidad();
    fallo = null;
    correos = [];
    terminar.mockClear();
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const get = (url: string, cookie?: string, instancia = app) =>
    instancia.inject({ method: "GET", url, headers: cookie ? { cookie } : {} }) as Promise<RespuestaInyectada>;
  const post = (url: string, payload: object, cookie?: string) =>
    app.inject({ method: "POST", url, payload, headers: cookie ? { cookie } : {} }) as Promise<RespuestaInyectada>;
  const cookieDe = (r: RespuestaInyectada, nombre: string) => {
    const c = r.cookies.find((x) => x.name === nombre);
    return c?.value ? `${nombre}=${c.value}` : undefined;
  };
  const estado = async (cookie?: string) => (await get("/auth/estado", cookie)).json();

  /** Recorre el acceso: ida a Google y retorno con la misma cookie. */
  async function entrar(consulta = "", cookieSesion = ""): Promise<RespuestaInyectada> {
    const ida = await get(`/auth/google${consulta}`);
    const cookie = [cookieDe(ida, NOMBRE_COOKIE_GOOGLE), cookieSesion].filter(Boolean).join("; ");
    return get("/auth/google/retorno?code=c&state=e", cookie);
  }

  async function registrar(email: string): Promise<string> {
    const r = await post("/auth/registro", { email, contrasena: CONTRASENA, nombre: "Ana" });
    return cookieDe(r, NOMBRE_COOKIE_SESION) ?? "";
  }

  describe("Desde la web", () => {
    it("dice a la app que Google está disponible", async () => {
    const r = await app.inject({ method: "GET", url: "/auth/google/disponible" });
    expect(r.json()).toEqual({ ok: true, datos: { disponible: true } });
  });

  it("RNF-08: envía a Google y guarda el acceso en una cookie HttpOnly breve", async () => {
      const r = await get("/auth/google");
      expect(r.statusCode).toBe(302);
      expect(r.headers).toMatchObject({ location: URL_GOOGLE, "cache-control": "no-store", "referrer-policy": "no-referrer" });
      expect(r.cookies.find((c) => c.name === NOMBRE_COOKIE_GOOGLE)).toMatchObject({
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
        maxAge: 600,
      });
    });

    it("A1: vuelve a la web con la sesión abierta y gasta la cookie del acceso", async () => {
      const r = await entrar();
      expect(r.statusCode).toBe(302);
      expect(r.headers.location).toBe(`${WEB}/`);
      expect(r.cookies.find((c) => c.name === NOMBRE_COOKIE_GOOGLE)?.maxAge).toBe(0);
      expect(await estado(cookieDe(r, NOMBRE_COOKIE_SESION))).toEqual({ ok: true, datos: { estado: "sin_perfil" } });
      expect(terminar).toHaveBeenCalledWith(
        new URLSearchParams({ code: "c", state: "e" }),
        expect.objectContaining({ estado: "e", nonce: "n", verificador: "v" }),
      );
    });

    it("A5: quien tiene perfil entra directo, con su rol", async () => {
      const equipo = await crearEquipo(su);
      await entrar();
      const { rows } = await su.query<{ id: string }>("SELECT id FROM cuenta WHERE email = $1", [identidad.email]);
      const { email } = identidad;
      await asignarPerfil(su, rows[0]?.id ?? "", { empresa: equipo.empresa, centro: equipo.rama, rol: "empleado", email });
      const r = await entrar();
      expect(await estado(cookieDe(r, NOMBRE_COOKIE_SESION))).toEqual({ ok: true, datos: { estado: "activo", rol: "empleado" } });
      expect(correos).toEqual([]);
    });

    it("RNF-08: sin la cookie del acceso no hay sesión (CSRF de login)", async () => {
      for (const cookie of [undefined, `${NOMBRE_COOKIE_GOOGLE}=basura`, `${NOMBRE_COOKIE_GOOGLE}=e30`]) {
        const r = await get("/auth/google/retorno?code=c&state=e", cookie);
        expect(r.headers.location).toBe(`${WEB}/acceso#error=GOOGLE_FALLIDO`);
        expect(cookieDe(r, NOMBRE_COOKIE_SESION)).toBeUndefined();
      }
      expect(terminar).not.toHaveBeenCalled();
    });

    it("A1: los fallos previstos vuelven a la pantalla de acceso con su motivo", async () => {
      fallo = new ErrorGoogle("GOOGLE_CANCELADO");
      expect((await entrar()).headers.location).toBe(`${WEB}/acceso#error=GOOGLE_CANCELADO`);
    });

    it("RNF-07: un fallo imprevisto se registra y no muestra detalles", async () => {
      const registro = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      fallo = new Error("detalle interno");
      expect((await entrar()).headers.location).toBe(`${WEB}/acceso#error=ERROR_INTERNO`);
      expect(registro).toHaveBeenCalled();
    });

    it("A1: si Google no responde al empezar, vuelve a la pantalla de acceso", async () => {
      empezar.mockRejectedValueOnce(new ErrorGoogle("GOOGLE_FALLIDO"));
      expect((await get("/auth/google")).headers.location).toBe(`${WEB}/acceso#error=GOOGLE_FALLIDO`);
    });

    it("M3: cierra la sesión anterior del navegador", async () => {
      const anterior = await registrar(nuevaIdentidad().email);
      await entrar("", anterior);
      expect(await estado(anterior)).toEqual({ ok: true, datos: { estado: "sin_sesion" } });
    });
  });

  describe("Cuentas que ya existían", () => {
    it("RNF-08: expulsa a quien registró antes el correo sin verificarlo, y avisa", async () => {
      const intruso = await registrar(identidad.email);
      const r = await entrar();
      await app.get(Cartero).vaciar();
      expect(await estado(cookieDe(r, NOMBRE_COOKIE_SESION))).toMatchObject({ datos: { estado: "sin_perfil" } });
      expect(await estado(intruso)).toMatchObject({ datos: { estado: "sin_sesion" } });
      expect((await post("/auth/login", { email: identidad.email, contrasena: CONTRASENA })).statusCode).toBe(401);
      expect(correos).toHaveLength(1);
      expect(correos[0]).toMatchObject({ para: identidad.email });
      expect(correos[0]?.texto).toContain("quitamos su contraseña");
    });

    it("A1: con el correo verificado enlaza y la contraseña sigue valiendo", async () => {
      await registrar(identidad.email);
      await su.query("UPDATE cuenta SET email_verificado_en = now() WHERE email = $1", [identidad.email]);
      expect((await entrar()).headers.location).toBe(`${WEB}/`);
      await app.get(Cartero).vaciar();
      expect((await post("/auth/login", { email: identidad.email, contrasena: CONTRASENA })).statusCode).toBe(200);
      expect(correos[0]?.texto).toContain("sigue funcionando");
    });

    it("RNF-08: si Google no es la autoridad del correo no entra en la cuenta existente", async () => {
      identidad = nuevaIdentidad({ autoritativo: false });
      const dueno = await registrar(identidad.email);
      const r = await entrar();
      expect(r.headers.location).toBe(`${WEB}/acceso#error=GOOGLE_NO_VINCULABLE`);
      expect(cookieDe(r, NOMBRE_COOKIE_SESION)).toBeUndefined();
      expect(await estado(dueno)).toMatchObject({ datos: { estado: "sin_perfil" } });
    });
  });

  describe("Desde la app móvil (PKCE)", () => {
    const verificador = randomBytes(32).toString("base64url");
    const reto = createHash("sha256").update(verificador).digest("base64url");
    const consulta = `?destino=app&reto=${reto}`;

    async function codigo(): Promise<string> {
      const r = await entrar(consulta);
      expect(cookieDe(r, NOMBRE_COOKIE_SESION)).toBeUndefined();
      const [base, valor] = String(r.headers.location).split("#codigo=");
      expect(base).toBe(MOVIL);
      return valor ?? "";
    }

    it("RNF-08: vuelve a la app con un código que se canjea una vez por la sesión", async () => {
      const valor = await codigo();
      const r = await post("/auth/google/canje", { codigo: valor, verificador });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({ ok: true, datos: { estado: "sin_perfil" } });
      expect(await estado(cookieDe(r, NOMBRE_COOKIE_SESION))).toMatchObject({ datos: { estado: "sin_perfil" } });
      const otra = await post("/auth/google/canje", { codigo: valor, verificador });
      expect(otra.statusCode).toBe(400);
      expect(otra.json()).toMatchObject({ error: { codigo: "ENLACE_INVALIDO" } });
    });

    it("RNF-08: quien intercepte el código no puede canjearlo sin el verificador", async () => {
      const r = await post("/auth/google/canje", { codigo: await codigo(), verificador: "x".repeat(43) });
      expect(r.statusCode).toBe(400);
      expect(cookieDe(r, NOMBRE_COOKIE_SESION)).toBeUndefined();
    });

    it("A1: los fallos vuelven a la app con su motivo", async () => {
      fallo = new ErrorGoogle("GOOGLE_CANCELADO");
      expect((await entrar(consulta)).headers.location).toBe(`${MOVIL}#error=GOOGLE_CANCELADO`);
      fallo = null;
      identidad = nuevaIdentidad({ autoritativo: false });
      await registrar(identidad.email);
      expect((await entrar(consulta)).headers.location).toBe(`${MOVIL}#error=GOOGLE_NO_VINCULABLE`);
    });

    it.each(["?destino=app", "?destino=app&reto=corto", "?destino=https://malo.test", `?reto=${reto}`])(
      "RNF-07: rechaza el inicio %s",
      async (mala) => {
        expect((await get(`/auth/google${mala}`)).statusCode).toBe(400);
      },
    );

    it("RNF-07: rechaza un canje mal formado", async () => {
      expect((await post("/auth/google/canje", { codigo: "corto", verificador })).statusCode).toBe(400);
    });
  });

  it("A1: sin Google configurado las rutas no existen; sin app móvil solo funciona la web", async () => {
    const sinGoogle = await levantarApp();
    const sinMovil = await levantarApp({}, { proveedorGoogle: { empezar, terminar } });
    try {
      expect((await get("/auth/google", undefined, sinGoogle)).statusCode).toBe(404);
      expect((await get("/auth/google/retorno", undefined, sinGoogle)).statusCode).toBe(404);
      expect((await get(`/auth/google?destino=app&reto=${"a".repeat(43)}`, undefined, sinMovil)).statusCode).toBe(400);
    } finally {
      await Promise.all([sinGoogle.close(), sinMovil.close()]);
    }
  });
});
