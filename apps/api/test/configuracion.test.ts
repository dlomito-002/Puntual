import { describe, expect, it } from "vitest";
import { cargarConfiguracion } from "../src/configuracion/configuracion.js";

const URL_VALIDA = "postgres://usuario:clave@localhost:5432/carrousel";

describe("Configuración (RNF-06: secretos validados al arrancar)", () => {
  it("carga la configuración mínima con valores por defecto", () => {
    expect(cargarConfiguracion({ DATABASE_URL: URL_VALIDA })).toEqual({
      urlBaseDatos: URL_VALIDA,
      puerto: 3000,
      cookieSegura: true,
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

  it("rechaza una URL que no es de Postgres", () => {
    expect(() => cargarConfiguracion({ DATABASE_URL: "mysql://x@y/z" })).toThrow(/DATABASE_URL/);
  });
});
