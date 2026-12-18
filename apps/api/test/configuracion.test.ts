import { describe, expect, it } from "vitest";
import { cargarConfiguracion } from "../src/configuracion/configuracion.js";

const URL_VALIDA = "postgres://usuario:clave@localhost:5432/carrousel";
const CORREO = {
  SMTP_URL: "smtp://127.0.0.1:1025",
  CORREO_REMITENTE: "no-responder@carrousel.test",
  URL_APP: "https://app.carrousel.test",
};
const MINIMA = { DATABASE_URL: URL_VALIDA, ...CORREO };

describe("Configuración (RNF-06: secretos validados al arrancar)", () => {
  it("carga la configuración mínima con valores por defecto", () => {
    expect(cargarConfiguracion(MINIMA)).toEqual({
      urlBaseDatos: URL_VALIDA,
      puerto: 3000,
      cookieSegura: true,
      vigenciaSesionHoras: 720,
      limiteAuthPorMinuto: 10,
      intentosFallidosPorCuenta: 10,
      proxiesConfiables: 0,
      origenesPermitidos: [],
      smtpUrl: "smtp://127.0.0.1:1025",
      correoRemitente: "no-responder@carrousel.test",
      urlApp: "https://app.carrousel.test",
      vigenciaRecuperacionMinutos: 60,
      google: null,
      urlAppMovil: null,
    });
  });

  it("lee el puerto y permite desactivar la cookie segura solo de forma explícita", () => {
    expect(cargarConfiguracion({ ...MINIMA, PUERTO: "8080", COOKIE_SEGURA: "false" })).toMatchObject({
      puerto: 8080,
      cookieSegura: false,
    });
  });

  it("falla al arrancar si falta la URL de la base de datos, sin mostrar valores", () => {
    expect(() => cargarConfiguracion({})).toThrow(/DATABASE_URL/);
  });

  it.each(["0", "70000", "abc"])("rechaza el puerto %s", (puerto) => {
    expect(() => cargarConfiguracion({ ...MINIMA, PUERTO: puerto })).toThrow(/PUERTO/);
  });

  it("lee la vigencia de la sesión y el límite de /auth", () => {
    expect(
      cargarConfiguracion({ ...MINIMA, SESION_HORAS: "12", LIMITE_AUTH_POR_MINUTO: "30" }),
    ).toMatchObject({ vigenciaSesionHoras: 12, limiteAuthPorMinuto: 30 });
  });

  it.each(["0", "2161", "1.5"])("rechaza una vigencia de sesión de %s horas", (horas) => {
    expect(() => cargarConfiguracion({ ...MINIMA, SESION_HORAS: horas })).toThrow(/SESION_HORAS/);
  });

  it.each(["0", "x"])("rechaza un límite de /auth de %s", (limite) => {
    expect(() => cargarConfiguracion({ ...MINIMA, LIMITE_AUTH_POR_MINUTO: limite })).toThrow(
      /LIMITE_AUTH_POR_MINUTO/,
    );
  });

  it("lee los proxies confiables y los orígenes permitidos", () => {
    expect(
      cargarConfiguracion({
        ...MINIMA,
        PROXIES_CONFIABLES: "1",
        ORIGENES_PERMITIDOS: "https://a.test, https://b.test",
        INTENTOS_FALLIDOS_POR_CUENTA: "5",
      }),
    ).toMatchObject({
      proxiesConfiables: 1,
      origenesPermitidos: ["https://a.test", "https://b.test"],
      intentosFallidosPorCuenta: 5,
    });
  });

  it.each(["no-es-url", "https://a.test/ruta", "ftp://a.test"])("rechaza el origen %s", (origen) => {
    expect(() => cargarConfiguracion({ ...MINIMA, ORIGENES_PERMITIDOS: origen })).toThrow(
      /ORIGENES_PERMITIDOS/,
    );
  });

  it("rechaza una URL que no es de Postgres", () => {
    expect(() => cargarConfiguracion({ ...MINIMA, DATABASE_URL: "mysql://x@y/z" })).toThrow(/DATABASE_URL/);
  });

  it.each(["SMTP_URL", "CORREO_REMITENTE", "URL_APP"])("A3: falla al arrancar si falta %s", (variable) => {
    expect(() => cargarConfiguracion({ ...MINIMA, [variable]: undefined })).toThrow(new RegExp(variable));
  });

  it("A3: no muestra la URL SMTP (puede llevar credenciales) cuando es inválida", () => {
    const cargar = () => cargarConfiguracion({ ...MINIMA, SMTP_URL: "http://usuario:secreto@x" });
    expect(cargar).toThrow(/SMTP_URL/);
    expect(cargar).not.toThrow(/secreto/);
  });

  it.each(["no-es-correo", "a@b@c.test"])("A3: rechaza el remitente %s", (remitente) => {
    expect(() => cargarConfiguracion({ ...MINIMA, CORREO_REMITENTE: remitente })).toThrow(/CORREO_REMITENTE/);
  });

  it.each(["app.test", "https://app.test/ruta", "javascript:alert(1)", "http://app.test"])("A3: rechaza la URL de la app %s", (url) => {
    expect(() => cargarConfiguracion({ ...MINIMA, URL_APP: url })).toThrow(/URL_APP/);
  });

  it.each(["http://localhost:5173", "http://127.0.0.1:5173"])("A3: admite http solo en local: %s", (url) => {
    expect(cargarConfiguracion({ ...MINIMA, URL_APP: url })).toMatchObject({ urlApp: url });
  });

  it("A3: acepta smtps y lee la vigencia del enlace de recuperación", () => {
    expect(
      cargarConfiguracion({ ...MINIMA, SMTP_URL: "smtps://u:p@smtp.test:465", RECUPERACION_MINUTOS: "30" }),
    ).toMatchObject({ smtpUrl: "smtps://u:p@smtp.test:465", vigenciaRecuperacionMinutos: 30 });
  });

  it.each(["4", "1441", "x"])("A3: rechaza una vigencia de recuperación de %s minutos", (minutos) => {
    expect(() => cargarConfiguracion({ ...MINIMA, RECUPERACION_MINUTOS: minutos })).toThrow(/RECUPERACION_MINUTOS/);
  });

  describe("Google (RNF-08)", () => {
    const GOOGLE = {
      GOOGLE_CLIENT_ID: "cliente",
      GOOGLE_CLIENT_SECRET: "secreto",
      GOOGLE_URL_RETORNO: "https://api.test/api/auth/google/retorno",
    };

    it("RNF-08: lee el cliente de Google y el enlace del APK", () => {
      expect(cargarConfiguracion({ ...MINIMA, ...GOOGLE, URL_APP_MOVIL: "https://app.test/abrir" })).toMatchObject({
        google: { clienteId: "cliente", secreto: "secreto", urlRetorno: GOOGLE.GOOGLE_URL_RETORNO },
        urlAppMovil: "https://app.test/abrir",
      });
    });

    it("RNF-08: el APK solo admite un esquema propio en local", () => {
      const movil = { ...MINIMA, URL_APP_MOVIL: "com.carrousel.app://acceso" };
      expect(() => cargarConfiguracion(movil)).toThrow(/App Link/);
      expect(cargarConfiguracion({ ...movil, URL_APP: "http://localhost:5173" })).toMatchObject({
        urlAppMovil: "com.carrousel.app://acceso",
      });
    });

    it.each(Object.keys(GOOGLE))("RNF-06: no arranca si falta %s y están las demás", (variable) => {
      expect(() => cargarConfiguracion({ ...MINIMA, ...GOOGLE, [variable]: undefined })).toThrow(/van juntas/);
    });

    it.each(["http://api.test/retorno", "https://api.test/retorno?x=1", "https://u:p@api.test/r", "retorno"])(
      "RNF-08: rechaza la URL de retorno %s",
      (url) => {
        expect(() => cargarConfiguracion({ ...MINIMA, ...GOOGLE, GOOGLE_URL_RETORNO: url })).toThrow(/GOOGLE_URL_RETORNO/);
      },
    );

    it.each(["javascript://x", "http://app.test", "intent://x", "com.app://x#y", "acceso"])(
      "RNF-08: rechaza el enlace del APK %s",
      (url) => {
        expect(() => cargarConfiguracion({ ...MINIMA, URL_APP_MOVIL: url })).toThrow(/URL_APP_MOVIL/);
      },
    );
  });
});
