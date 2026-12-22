import { describe, expect, it } from "vitest";
import { leerOrden } from "../../src/consola/ordenes.js";

describe("Leer una orden de la consola", () => {
  it("entra con un nombre corto y un correo, y la contraseña no va en la orden", () => {
    expect(leerOrden("entrar Ana ana@empresa.com")).toEqual({ tipo: "entrar", alias: "ana", correo: "ana@empresa.com" });
    expect(leerOrden("entrar ana ana@empresa.com secreta")).toEqual({
      tipo: "error",
      mensaje: "La contraseña no se escribe en la orden: te la pido después, sin que se vea.",
    });
    expect(leerOrden("entrar ana")).toMatchObject({ tipo: "error", mensaje: expect.stringContaining("entrar <nombre> <correo>") });
    expect(leerOrden("entrar ana sin-arroba")).toMatchObject({ tipo: "error", mensaje: expect.stringContaining("no es un correo") });
    expect(leerOrden("entrar ana/luis ana@empresa.com")).toMatchObject({ tipo: "error", mensaje: expect.stringContaining("letras, números") });
    expect(leerOrden(`entrar ${"a".repeat(20)} ana@empresa.com`)).toMatchObject({ tipo: "entrar", alias: "a".repeat(20) });
    expect(leerOrden(`entrar ${"a".repeat(21)} ana@empresa.com`)).toMatchObject({ tipo: "error", mensaje: expect.stringContaining("(hasta 20)") });
  });

  it("una petición lleva método, ruta y, si hace falta, un cuerpo JSON", () => {
    expect(leerOrden("como ana GET /yo")).toEqual({ tipo: "peticion", alias: "ana", metodo: "GET", ruta: "/yo", cuerpo: undefined });
    expect(leerOrden("  como ANA  patch /empresa   {\"zonaHoraria\": \"Europe/Madrid\"} ")).toEqual({
      tipo: "peticion",
      alias: "ana",
      metodo: "PATCH",
      ruta: "/empresa",
      cuerpo: { zonaHoraria: "Europe/Madrid" },
    });
    expect(leerOrden("get /salud")).toEqual({ tipo: "peticion", alias: null, metodo: "GET", ruta: "/salud", cuerpo: undefined });
    expect(leerOrden("DELETE /x")).toMatchObject({ metodo: "DELETE" });
    expect(leerOrden("PUT /x []")).toMatchObject({ metodo: "PUT", cuerpo: [] });
    expect(leerOrden("GET /solicitudes/reporte?desde=2026-12-01&hasta=2026-12-31")).toMatchObject({
      ruta: "/solicitudes/reporte?desde=2026-12-01&hasta=2026-12-31",
    });
  });

  it("rechaza lo que no se puede enviar tal cual, antes de enviarlo", () => {
    const errores: [string, string][] = [
      ["como ana GET", "como <nombre> <MÉTODO> <ruta>"],
      ["como ana", "como <nombre> <MÉTODO> <ruta>"],
      ["como", "como <nombre> <MÉTODO> <ruta>"],
      ["como ana FETCH /yo", "No entiendo «FETCH»"],
      ["como ana GET yo", "La ruta empieza por /"],
      ["GET https://otro-sitio.invalid/yo", "La ruta empieza por /"],
      ["GET /yo {}", "Una petición GET no lleva cuerpo."],
      ["POST /solicitudes {\"motivo\": ", "El cuerpo no es JSON válido"],
    ];
    for (const [linea, mensaje] of errores) {
      expect({ linea, orden: leerOrden(linea) }).toEqual({ linea, orden: { tipo: "error", mensaje: expect.stringContaining(mensaje) } });
    }
  });

  it("entiende las órdenes de la consola y nada más", () => {
    expect(leerOrden("")).toEqual({ tipo: "nada" });
    expect(leerOrden("   ")).toEqual({ tipo: "nada" });
    expect(leerOrden("ayuda")).toEqual({ tipo: "ayuda" });
    expect(leerOrden("?")).toEqual({ tipo: "ayuda" });
    expect(leerOrden("Quienes")).toEqual({ tipo: "quienes" });
    expect(leerOrden("quiénes")).toEqual({ tipo: "quienes" });
    expect(leerOrden("fin")).toEqual({ tipo: "fin" });
    expect(leerOrden("salir ana")).toEqual({ tipo: "salir", alias: "ana" });
    expect(leerOrden("salir")).toMatchObject({ tipo: "error", mensaje: expect.stringContaining("salir <nombre>") });
    expect(leerOrden("salir ana luis")).toMatchObject({ tipo: "error", mensaje: expect.stringContaining("salir <nombre>") });
    expect(leerOrden("hola")).toEqual({ tipo: "error", mensaje: "No entiendo «hola». Escribe «ayuda» para ver las órdenes." });
  });
});
