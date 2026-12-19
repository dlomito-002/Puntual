import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NOMBRE_COOKIE_SESION, asignarPerfil, conectarSuperusuario, crearEquipo, type Equipo, levantarApp } from "./apoyo.js";

const CONTRASENA = "una-clave-larga-1";
const nuevoEmail = (): string => `auth-${randomUUID().slice(0, 8)}@ejemplo.test`;

interface RespuestaInyectada {
  statusCode: number;
  json: () => unknown;
  headers: Record<string, unknown>;
  cookies: { name: string; value: string; httpOnly?: boolean; secure?: boolean; sameSite?: string; path?: string; maxAge?: number }[];
}

/** Extrae "nombre=valor" de la cookie de sesión emitida. */
function cookieDe(r: RespuestaInyectada): string {
  const c = r.cookies.find((x) => x.name === NOMBRE_COOKIE_SESION);
  if (!c?.value) {
    throw new Error("la respuesta no emitió la cookie de sesión");
  }
  return `${c.name}=${c.value}`;
}

describe("Autenticación con correo y contraseña (A1, A2, A3, A5)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
    equipo = await crearEquipo(su);
  });

  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const post = (url: string, payload: unknown, cookie?: string) =>
    app.inject({ method: "POST", url, payload: payload as object, headers: cookie ? { cookie } : {} }) as Promise<RespuestaInyectada>;
  const get = (url: string, cookie?: string) =>
    app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} }) as Promise<RespuestaInyectada>;

  const registrar = (email = nuevoEmail(), contrasena = CONTRASENA, nombre = "Ana Pérez") =>
    post("/auth/registro", { email, contrasena, nombre });
  const login = (email: string, contrasena = CONTRASENA) => post("/auth/login", { email, contrasena });

  /** Registra una cuenta y le da un perfil activo en la rama del equipo. */
  async function personaConPerfil(rol = "empleado"): Promise<{ email: string; id: string }> {
    const email = nuevoEmail();
    await registrar(email);
    const { rows } = await su.query<{ id: string }>("SELECT id FROM cuenta WHERE email = $1", [email]);
    const id = rows[0]?.id ?? "";
    await asignarPerfil(su, id, { empresa: equipo.empresa, centro: equipo.rama, rol, email });
    return { email, id };
  }

  describe("A2: crear cuenta", () => {
    it("A2: crea la cuenta sin perfil e inicia sesión con una cookie segura", async () => {
      const r = await registrar();
      expect(r.statusCode).toBe(201);
      expect(r.json()).toEqual({ ok: true, datos: { estado: "sin_perfil" } });
      const cookie = r.cookies.find((c) => c.name === NOMBRE_COOKIE_SESION);
      expect(cookie?.name).toBe("__Host-carrousel_sesion");
      expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
      expect(cookie?.maxAge).toBe(24 * 3600);
    });

    it("A2: guarda el correo normalizado y el nombre, nunca la contraseña en claro", async () => {
      const email = nuevoEmail();
      await registrar(`  ${email.toUpperCase()} `);
      const { rows } = await su.query("SELECT email, nombre, contrasena_hash FROM cuenta WHERE email = $1", [email]);
      expect(rows[0]).toMatchObject({ email, nombre: "Ana Pérez" });
      expect(rows[0]?.contrasena_hash).toMatch(/^\$argon2id\$/);
    });

    it("A2: un correo ya registrado responde 409 CORREO_EN_USO", async () => {
      const email = nuevoEmail();
      await registrar(email);
      const r = await registrar(email.toUpperCase());
      expect(r.statusCode).toBe(409);
      expect(r.json()).toMatchObject({ ok: false, error: { codigo: "CORREO_EN_USO" } });
    });

    it.each([
      ["correo inválido", { email: "no-es-correo", contrasena: CONTRASENA, nombre: "Ana" }],
      ["correo con caracteres de control", { email: "ana\u0000@ejemplo.test", contrasena: CONTRASENA, nombre: "Ana" }],
      ["contraseña corta", { email: "ana@ejemplo.test", contrasena: "corta", nombre: "Ana" }],
      ["contraseña larguísima", { email: "ana@ejemplo.test", contrasena: "x".repeat(129), nombre: "Ana" }],
      ["nombre vacío", { email: "ana@ejemplo.test", contrasena: CONTRASENA, nombre: "   " }],
      ["campos de más", { email: "ana@ejemplo.test", contrasena: CONTRASENA, nombre: "Ana", rol: "admin" }],
      ["sin cuerpo", undefined],
    ])("RNF-07: rechaza la solicitud con %s", async (_caso, cuerpo) => {
      const r = await post("/auth/registro", cuerpo);
      expect(r.statusCode).toBe(400);
      expect(r.json()).toMatchObject({ ok: false, error: { codigo: "SOLICITUD_INVALIDA" } });
    });
  });

  describe("A1: iniciar sesión", () => {
    it("A1: con credenciales correctas entra y la cookie sirve para /yo", async () => {
      const { email, id } = await personaConPerfil();
      const r = await login(email.toUpperCase());
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({ ok: true, datos: { estado: "activo", rol: "empleado" } });
      const yo = await get("/yo", cookieDe(r));
      expect(yo.json()).toMatchObject({ ok: true, datos: { id } });
    });

    it("A1: contraseña incorrecta y correo inexistente dan el mismo error, sin revelar si el correo existe", async () => {
      const { email } = await personaConPerfil();
      const mala = await login(email, "otra-clave-larga");
      const inexistente = await login(nuevoEmail());
      expect(mala.statusCode).toBe(401);
      expect(inexistente.statusCode).toBe(401);
      expect(mala.json()).toEqual(inexistente.json());
      expect(mala.json()).toMatchObject({ ok: false, error: { codigo: "CREDENCIALES_INVALIDAS" } });
      expect(mala.cookies).toEqual([]);
    });

    it("A1: una cuenta sin contraseña (solo Google) no entra con contraseña", async () => {
      const email = nuevoEmail();
      await su.query("INSERT INTO cuenta (email, nombre) VALUES ($1, 'Solo Google')", [email]);
      const r = await login(email);
      expect(r.statusCode).toBe(401);
      expect(r.json()).toMatchObject({ error: { codigo: "CREDENCIALES_INVALIDAS" } });
    });

    it("M3: entrar con una cookie previa revoca esa sesión", async () => {
      const { email } = await personaConPerfil();
      const vieja = cookieDe(await login(email));
      const nueva = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email, contrasena: CONTRASENA },
        headers: { cookie: vieja },
      });
      expect(nueva.statusCode).toBe(200);
      expect((await get("/yo", vieja)).statusCode).toBe(401);
      expect((await get("/yo", cookieDe(nueva as RespuestaInyectada))).statusCode).toBe(200);
    });

    it("L1: un cuerpo demasiado grande responde 413, no 500", async () => {
      const r = await post("/auth/login", { email: "a@b.com", contrasena: "x".repeat(2_000_000) });
      expect(r.statusCode).toBe(413);
      expect(r.json()).toMatchObject({ ok: false, error: { codigo: "SOLICITUD_INVALIDA" } });
    });

    it("A1: rechaza un cuerpo inválido con 400", async () => {
      const r = await post("/auth/login", { email: "ana@ejemplo.test" });
      expect(r.statusCode).toBe(400);
    });

    it.each(["application/x-www-form-urlencoded", "text/plain", "multipart/form-data; boundary=x"])(
      "CSRF: un cuerpo %s (lo que puede enviar un formulario de otro sitio) responde 415",
      async (tipo) => {
        const r = await app.inject({
          method: "POST",
          url: "/auth/login",
          payload: "email=a%40b.com&contrasena=x",
          headers: { "content-type": tipo },
        });
        expect(r.statusCode).toBe(415);
        expect(r.json()).toMatchObject({ ok: false, error: { codigo: "TIPO_NO_ADMITIDO" } });
      },
    );

    it("RNF-07: un JSON mal formado responde 400 con el envoltorio común", async () => {
      const r = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: "{no es json",
        headers: { "content-type": "application/json" },
      });
      expect(r.statusCode).toBe(400);
      expect(r.json()).toMatchObject({ ok: false, error: { codigo: "SOLICITUD_INVALIDA" } });
    });
  });

  describe("A5: estado de acceso", () => {
    it("A5: sin cookie → sin_sesion", async () => {
      expect((await get("/auth/estado")).json()).toEqual({ ok: true, datos: { estado: "sin_sesion" } });
    });

    it("A5: cookie inválida → sin_sesion", async () => {
      const r = await get("/auth/estado", `${NOMBRE_COOKIE_SESION}=basura`);
      expect(r.json()).toEqual({ ok: true, datos: { estado: "sin_sesion" } });
    });

    it("A5: cuenta sin perfil → sin_perfil", async () => {
      const r = await registrar();
      expect((await get("/auth/estado", cookieDe(r))).json()).toEqual({ ok: true, datos: { estado: "sin_perfil" } });
    });

    it("A5: perfil activo → activo con su rol", async () => {
      const { email } = await personaConPerfil("admin");
      const r = await login(email);
      expect((await get("/auth/estado", cookieDe(r))).json()).toEqual({
        ok: true,
        datos: { estado: "activo", rol: "admin" },
      });
    });

    it("A5: perfil inactivo → perfil_inactivo", async () => {
      const { email, id } = await personaConPerfil();
      const r = await login(email);
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [id]);
      expect((await get("/auth/estado", cookieDe(r))).json()).toEqual({
        ok: true,
        datos: { estado: "perfil_inactivo" },
      });
    });

    it("A5 / RP-03: una sesión obsoleta se revoca y cuenta como sin_sesion", async () => {
      const { email, id } = await personaConPerfil();
      const cookie = cookieDe(await login(email));
      await su.query("UPDATE perfil SET rol = 'admin' WHERE id = $1", [id]);
      expect((await get("/auth/estado", cookie)).json()).toEqual({ ok: true, datos: { estado: "sin_sesion" } });
      await su.query("UPDATE perfil SET rol = 'empleado' WHERE id = $1", [id]);
      expect((await get("/yo", cookie)).json()).toMatchObject({ error: { codigo: "SESION_INVALIDA" } });
    });
  });

  describe("Cerrar sesión", () => {
    it("revoca la sesión y borra la cookie", async () => {
      const { email } = await personaConPerfil();
      const cookie = cookieDe(await login(email));
      const r = await post("/auth/logout", {}, cookie);
      expect(r.statusCode).toBe(200);
      expect(r.cookies.find((c) => c.name === NOMBRE_COOKIE_SESION)?.value).toBe("");
      expect((await get("/yo", cookie)).json()).toMatchObject({ error: { codigo: "SESION_INVALIDA" } });
    });

    it("sin cookie o con una cookie inválida también responde bien", async () => {
      expect((await post("/auth/logout", {})).statusCode).toBe(200);
      expect((await post("/auth/logout", {}, `${NOMBRE_COOKIE_SESION}=basura`)).statusCode).toBe(200);
    });
  });

  describe("A3: cambiar contraseña", () => {
    const NUEVA = "nueva-clave-larga-2";

    it("A3: exige sesión", async () => {
      const r = await post("/auth/contrasena", { actual: CONTRASENA, nueva: NUEVA });
      expect(r.statusCode).toBe(401);
    });

    it("A3: con la contraseña actual incorrecta responde 400 CONTRASENA_INCORRECTA", async () => {
      const { email } = await personaConPerfil();
      const cookie = cookieDe(await login(email));
      const r = await post("/auth/contrasena", { actual: "no-es-la-actual", nueva: NUEVA }, cookie);
      expect(r.statusCode).toBe(400);
      expect(r.json()).toMatchObject({ error: { codigo: "CONTRASENA_INCORRECTA" } });
    });

    it("A3: rechaza una nueva contraseña corta", async () => {
      const { email } = await personaConPerfil();
      const cookie = cookieDe(await login(email));
      const r = await post("/auth/contrasena", { actual: CONTRASENA, nueva: "corta" }, cookie);
      expect(r.statusCode).toBe(400);
    });

    it("A3: cambia la contraseña, conserva la sesión actual y cierra las demás", async () => {
      const { email } = await personaConPerfil();
      const actual = cookieDe(await login(email));
      const otra = cookieDe(await login(email));

      const r = await post("/auth/contrasena", { actual: CONTRASENA, nueva: NUEVA }, actual);

      expect(r.statusCode).toBe(200);
      expect((await get("/yo", actual)).statusCode).toBe(200);
      expect((await get("/yo", otra)).statusCode).toBe(401);
      expect((await login(email)).statusCode).toBe(401);
      expect((await login(email, NUEVA)).statusCode).toBe(200);
    });
  });
});

describe("Límite de intentos en /auth (seguridad)", () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await levantarApp({ limiteAuthPorMinuto: 3 });
  });

  afterAll(async () => {
    await app.close();
  });

  it("tras superar el límite responde 429 DEMASIADAS_SOLICITUDES con el envoltorio común", async () => {
    const intento = () =>
      app.inject({ method: "POST", url: "/auth/login", payload: { email: nuevoEmail(), contrasena: CONTRASENA } });
    for (let i = 0; i < 3; i++) {
      expect((await intento()).statusCode).toBe(401);
    }
    const r = await intento();
    expect(r.statusCode).toBe(429);
    expect(r.json()).toMatchObject({ ok: false, error: { codigo: "DEMASIADAS_SOLICITUDES" } });
  });

  it("H1: variantes codificadas de la URL comparten el mismo contador", async () => {
    const otra = await levantarApp({ limiteAuthPorMinuto: 2 });
    try {
      const pedir = (url: string) =>
        otra.inject({ method: "POST", url, payload: { email: nuevoEmail(), contrasena: CONTRASENA } });
      expect((await pedir("/auth/login")).statusCode).toBe(401);
      expect((await pedir("/%61uth/login")).statusCode).toBe(401);
      expect((await pedir("/auth/log%69n")).statusCode).toBe(429);
    } finally {
      await otra.close();
    }
  });

  it("RNF-07: cien personas con la misma wifi pueden abrir la app a la vez, y aun así hay un tope por IP", async () => {
    const otra = await levantarApp();
    const abrirLaApp = async (veces: number) => {
      const r = await Promise.all(Array.from({ length: veces }, () => otra.inject({ method: "GET", url: "/salud" })));
      return r.filter(({ statusCode }) => statusCode === 429).length;
    };
    try {
      // Cada una pide unas diez cosas: estado, perfil, resumen, parques, canal de avisos…
      expect(await abrirLaApp(100 * 10)).toBe(0);
      expect(await abrirLaApp(1000)).toBeGreaterThan(0);
    } finally {
      await otra.close();
    }
  });

  it("consultar el estado y salir no usan el límite estricto: una cuadrilla comparte IP", async () => {
    for (const url of ["/auth/estado", "/auth/google/disponible"]) {
      for (let i = 0; i < 5; i++) {
        expect((await app.inject({ method: "GET", url })).statusCode).toBe(200);
      }
    }
    for (let i = 0; i < 5; i++) {
      expect((await app.inject({ method: "GET", url: "/auth/alta" })).statusCode).toBe(401);
      expect((await app.inject({ method: "POST", url: "/auth/logout" })).statusCode).toBe(200);
    }
  });

  it("el resto de rutas no usa el límite estricto de /auth", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await app.inject({ method: "GET", url: "/salud" })).statusCode).toBe(200);
    }
  });
});

describe("Límite de intentos fallidos por cuenta", () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await levantarApp({ intentosFallidosPorCuenta: 2 });
  });

  afterAll(async () => {
    await app.close();
  });

  const login = (email: string, contrasena: string, ip: string) =>
    app.inject({ method: "POST", url: "/auth/login", payload: { email, contrasena }, remoteAddress: ip });

  it("H2: tras los fallos permitidos bloquea esa cuenta aunque cambie la IP", async () => {
    const email = nuevoEmail();
    await app.inject({ method: "POST", url: "/auth/registro", payload: { email, contrasena: CONTRASENA, nombre: "Ana" } });

    expect((await login(email, "mala-1-xxxxx", "10.0.0.1")).statusCode).toBe(401);
    expect((await login(email, "mala-2-xxxxx", "10.0.0.2")).statusCode).toBe(401);
    const bloqueado = await login(email, CONTRASENA, "10.0.0.3");
    expect(bloqueado.statusCode).toBe(429);
    expect(bloqueado.json()).toMatchObject({ error: { codigo: "DEMASIADAS_SOLICITUDES" } });
  });

  it("H2: un acierto antes del límite reinicia el contador", async () => {
    const email = nuevoEmail();
    await app.inject({ method: "POST", url: "/auth/registro", payload: { email, contrasena: CONTRASENA, nombre: "Ana" } });

    expect((await login(email, "mala-1-xxxxx", "10.0.1.1")).statusCode).toBe(401);
    expect((await login(email, CONTRASENA, "10.0.1.1")).statusCode).toBe(200);
    expect((await login(email, "mala-2-xxxxx", "10.0.1.1")).statusCode).toBe(401);
    expect((await login(email, CONTRASENA, "10.0.1.1")).statusCode).toBe(200);
  });

  it("H2: el bloqueo de una cuenta no afecta a otra", async () => {
    const email = nuevoEmail();
    await app.inject({ method: "POST", url: "/auth/registro", payload: { email, contrasena: CONTRASENA, nombre: "Ana" } });
    for (let i = 0; i < 3; i++) {
      await login(nuevoEmail(), "mala-xxxxxxx", "10.0.2.1");
    }
    expect((await login(email, CONTRASENA, "10.0.2.1")).statusCode).toBe(200);
  });
});

describe("Origen de las peticiones (CSRF, M4)", () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await levantarApp({ origenesPermitidos: ["https://app.ejemplo.test"] });
  });

  afterAll(async () => {
    await app.close();
  });

  const login = (origen?: string) =>
    app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: nuevoEmail(), contrasena: CONTRASENA },
      headers: origen ? { origin: origen } : {},
    });

  it("M4: una escritura desde un origen no permitido responde 403 ORIGEN_NO_PERMITIDO", async () => {
    const r = await login("https://malicioso.test");
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ ok: false, error: { codigo: "ORIGEN_NO_PERMITIDO" } });
  });

  it("M4: desde un origen permitido o sin cabecera Origin pasa", async () => {
    expect((await login("https://app.ejemplo.test")).statusCode).toBe(401);
    expect((await login()).statusCode).toBe(401);
  });

  it("M4: las lecturas no se filtran por origen", async () => {
    const r = await app.inject({ method: "GET", url: "/salud", headers: { origin: "https://malicioso.test" } });
    expect(r.statusCode).toBe(200);
  });
});

describe("Proxies confiables (H2)", () => {
  const ipVista = async (proxiesConfiables: number): Promise<number> => {
    const app = await levantarApp({ proxiesConfiables, limiteAuthPorMinuto: 1 });
    try {
      const pedir = (xff: string) =>
        app.inject({
          method: "POST",
          url: "/auth/login",
          payload: { email: nuevoEmail(), contrasena: CONTRASENA },
          headers: { "x-forwarded-for": xff },
        });
      await pedir("1.1.1.1");
      return (await pedir("2.2.2.2")).statusCode;
    } finally {
      await app.close();
    }
  };

  it("H2: sin proxies confiables, X-Forwarded-For no cambia la IP (no se puede esquivar el límite)", async () => {
    expect(await ipVista(0)).toBe(429);
  });

  it("H2: con un proxy confiable, cada cliente real tiene su propio contador", async () => {
    expect(await ipVista(1)).toBe(401);
  });
});
