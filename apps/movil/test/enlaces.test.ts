import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ENLACES, ID_APP } from "@carrousel/esquemas";
import { describe, expect, it } from "vitest";

const leer = (ruta: string): string => readFileSync(join(import.meta.dirname, "../android/app", ruta), "utf8");
const todos = (texto: string, patron: RegExp): string[] => [...texto.matchAll(patron)].map(([, valor]) => valor ?? "").sort();

describe("lo que Android tiene escrito aparte", () => {
  it("RNF-08: la app abre justo los enlaces de los correos y la vuelta de Google", () => {
    expect(todos(leer("src/main/AndroidManifest.xml"), /android:path="([^"]+)"/g)).toEqual(Object.values(ENLACES).sort());
  });

  it("RNF-08: reconoce la vuelta de Google para que «atrás» no lleve al acceso", () => {
    expect(todos(leer("src/main/java/com/carrousel/app/MainActivity.java"), /VOLVER_DE_GOOGLE = "([^"]+)"/g)).toEqual([ENLACES.volverDeGoogle]);
  });

  it("el identificador es el mismo que usa la web para volver a la app", () => {
    expect(todos(leer("build.gradle"), /applicationId "([^"]+)"/g)).toEqual([ID_APP]);
  });
});
