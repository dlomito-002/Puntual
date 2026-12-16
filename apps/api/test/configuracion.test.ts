import { describe, expect, it } from "vitest";
import { cargarConfiguracion } from "../src/configuracion/configuracion.js";

const URL_VALIDA = "postgres://usuario:clave@localhost:5432/carrousel";

describe("Configuración (RNF-06: secretos validados al arrancar)", () => {
  it("carga la configuración mínima con valores por defecto", () => {
    expect(cargarConfiguracion({ DATABASE_URL: URL_VALIDA })).toEqual({
      urlBaseDatos: URL_VALIDA,
      puerto: 3000,
      cookieSegura: true,
      vigenciaSesionHoras: 720,
      limiteAuthPorMinuto: 10,
      intentosFallidosPorCuenta: 10,
      proxiesConfiables: 0,
      origenesPermitidos: [],
    });
  });

  it("lee el puerto y permite desactivar la cookie segura solo de forma explícita", () => {
    expect(cargarConfiguracion({ DATABASE_URL: URL_VALIDA, PUERTO: "8080", COOKIE_SEGURA: "false" })).toMatchObject({
      puerto: 8080,
      cookieSegura: false,
    });
  });

  it("falla al arrancar si falta la URL de la base de datos, sin mostrar valores", () => {
    expect(() => cargarConfiguracion({})).toThrow(/DATABASE_URL/);
  });

  it.each(["0", "70000", "abc"])("rechaza el puerto %s", (puerto) => {
    expect(() => cargarConfiguracion({ DATABASE_URL: URL_VALIDA, PUERTO: puerto })).toThrow(/PUERTO/);
  });

  it("lee la vigencia de la sesión y el límite de /auth", () => {
    expect(
      cargarConfiguracion({ DATABASE_URL: URL_VALIDA, SESION_HORAS: "12", LIMITE_AUTH_POR_MINUTO: "30" }),
    ).toMatchObject({ vigenciaSesionHoras: 12, limiteAuthPorMinuto: 30 });
  });

  it.each(["0", "2161", "1.5"])("rechaza una vigencia de sesión de %s horas", (horas) => {
    expect(() => cargarConfiguracion({ DATABASE_URL: URL_VALIDA, SESION_HORAS: horas })).toThrow(/SESION_HORAS/);
  });

  it.each(["0", "x"])("rechaza un límite de /auth de %s", (limite) => {
    expect(() => cargarConfiguracion({ DATABASE_URL: URL_VALIDA, LIMITE_AUTH_POR_MINUTO: limite })).toThrow(
      /LIMITE_AUTH_POR_MINUTO/,
    );
  });

  it("lee los proxies confiables y los orígenes permitidos", () => {
    expect(
      cargarConfiguracion({
        DATABASE_URL: URL_VALIDA,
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
    expect(() => cargarConfiguracion({ DATABASE_URL: URL_VALIDA, ORIGENES_PERMITIDOS: origen })).toThrow(
      /ORIGENES_PERMITIDOS/,
    );
  });

  it("rechaza una URL que no es de Postgres", () => {
    expect(() => cargarConfiguracion({ DATABASE_URL: "mysql://x@y/z" })).toThrow(/DATABASE_URL/);
  });
});
