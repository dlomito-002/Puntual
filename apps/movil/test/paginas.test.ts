import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { conDireccion } from "../src/paginas.js";

const plantilla = readFileSync(new URL("../paginas/sin-conexion.html", import.meta.url), "utf8");

describe("página sin conexión", () => {
  it("«Reintentar» abre la app publicada: la página se sirve desde otro origen", () => {
    expect(conDireccion(plantilla, "https://app.ejemplo.com")).toContain('location.replace("https://app.ejemplo.com")');
  });

  it("se niega si la plantilla no dice dónde va la dirección", () => {
    expect(() => conDireccion("<p>Sin conexión</p>", "https://app.ejemplo.com")).toThrow(/plantilla/);
  });
});
