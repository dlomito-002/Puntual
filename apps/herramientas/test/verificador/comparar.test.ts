import { type Catalogo, CATALOGO_ESPERADO } from "@carrousel/db/catalogo";
import { describe, expect, it } from "vitest";
import { compararCatalogos } from "../../src/verificador/comparar.js";

const VACIO: Catalogo = {
  servidor: {}, extensiones: {}, tablas: {}, columnas: {}, restricciones: {}, indices: {}, politicas: {}, disparadores: {}, reglas: {}, funciones: {}, vistas: {}, otros: {}, permisos: {},
};
const con = (cambios: Partial<Catalogo>): Catalogo => ({ ...VACIO, ...cambios });

describe("Comparar el esquema con el esperado", () => {
  it("si son iguales no hay nada que contar, aunque el orden sea otro", () => {
    expect(compararCatalogos(CATALOGO_ESPERADO, structuredClone(CATALOGO_ESPERADO))).toEqual([]);
    expect(compararCatalogos(con({ tablas: { a: "x", b: "y" } }), con({ tablas: { b: "y", a: "x" } }))).toEqual([]);
  });

  it("dice qué falta, qué sobra y qué no coincide, con lo que se esperaba y lo que hay", () => {
    const esperado = con({ servidor: { Postgres: "17" }, tablas: { perfil: "RLS forzado", jornada: "RLS forzado" }, permisos: { "SELECT en perfil para carrousel_app": "concedido" } });
    const actual = con({ servidor: { Postgres: "16" }, tablas: { perfil: "RLS desactivado" }, permisos: { "SELECT en perfil para carrousel_app": "concedido", "DELETE en perfil para PUBLIC": "concedido" } });
    expect(compararCatalogos(esperado, actual)).toEqual([
      "No coincide la versión de Postgres: se esperaba «17» y hay «16».",
      "Falta la tabla jornada.",
      "No coincide la tabla perfil: se esperaba «RLS forzado» y hay «RLS desactivado».",
      "Sobra el permiso DELETE en perfil para PUBLIC.",
    ]);
  });

  it("de una función o una vista dice si cambió por dentro o cómo se ejecuta, sin enseñar la huella", () => {
    const funcion = (definicion: string) => con({ funciones: { "f()": definicion } });
    expect(compararCatalogos(funcion("RETURNS int sql SECURITY DEFINER · aaa"), funcion("RETURNS int sql SECURITY DEFINER · bbb"))).toEqual([
      "No coincide la función f(): su contenido es otro.",
    ]);
    expect(compararCatalogos(funcion("RETURNS int sql SECURITY DEFINER · aaa"), funcion("RETURNS int sql SECURITY INVOKER · bbb"))).toEqual([
      "No coincide la función f(): se esperaba «RETURNS int sql SECURITY DEFINER» y hay «RETURNS int sql SECURITY INVOKER».",
    ]);
  });

  it("admite la forma en que queda al restaurar una copia, pero ninguna otra", () => {
    const restriccion = (definicion: string) => con({ restricciones: { "t.r": definicion } });
    const variantes = { restricciones: { "t.r": "CHECK (a AND b AND c)" } };
    expect(compararCatalogos(restriccion("CHECK ((a AND b) AND c)"), restriccion("CHECK (a AND b AND c)"), variantes)).toEqual([]);
    expect(compararCatalogos(restriccion("CHECK ((a AND b) AND c)"), restriccion("CHECK (a AND b)"), variantes)).toHaveLength(1);
  });

  it("junta en una línea las definiciones de varias", () => {
    const politica = (definicion: string) => con({ politicas: { "t.p": definicion } });
    expect(compararCatalogos(politica("USING (a\n   FROM b)"), politica("USING (true)"))).toEqual([
      "No coincide la política t.p: se esperaba «USING (a FROM b)» y hay «USING (true)».",
    ]);
  });

  it("si faltan muchas cosas de una clase las resume, pero lo que sobra se enseña siempre entero", () => {
    const muchas = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`f${i}()`, "x"]));
    expect(compararCatalogos(con({ funciones: muchas }), VACIO)).toEqual(["Faltan 11 funciones, por ejemplo f0()."]);
    expect(compararCatalogos(VACIO, con({ funciones: muchas }))).toHaveLength(11);
    const diez = Object.fromEntries(Object.entries(muchas).slice(0, 10));
    expect(compararCatalogos(con({ funciones: diez }), VACIO)).toHaveLength(10);
  });

  it("una extensión de más no importa: las trae puestas la imagen del servidor", () => {
    expect(compararCatalogos(con({ extensiones: { citext: "instalada" } }), con({ extensiones: { postgis_topology: "instalada" } }))).toEqual([
      "Falta la extensión citext.",
    ]);
  });
});
