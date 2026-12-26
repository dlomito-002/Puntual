import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { entornoAndroid } from "../src/entorno-android.js";

const JAVA_DE_STUDIO = "/Applications/Android Studio.app/Contents/jbr/Contents/Home";
const SDK_DE_STUDIO = join("/Users/ana", "Library/Android/sdk");
const existe =
  (...rutas: string[]) =>
  (ruta: string): boolean =>
    rutas.includes(ruta);

describe("herramientas de Android", () => {
  it("usa las que indique el entorno", () => {
    const entorno = { JAVA_HOME: "/jdk", ANDROID_HOME: "/sdk" };

    expect(entornoAndroid(entorno, "/Users/ana", existe("/jdk", "/sdk", JAVA_DE_STUDIO, SDK_DE_STUDIO), "darwin")).toEqual(entorno);
  });

  it("en Windows, las de Android Studio están en otras carpetas", () => {
    const java = "C:\\Program Files\\Android\\Android Studio\\jbr";
    const sdk = join("/Users/ana", "AppData/Local/Android/Sdk");

    expect(entornoAndroid({}, "/Users/ana", existe(java, sdk), "win32")).toEqual({ JAVA_HOME: java, ANDROID_HOME: sdk });
  });

  it("sin nada en el entorno, usa las de Android Studio en un Mac", () => {
    expect(entornoAndroid({}, "/Users/ana", existe(JAVA_DE_STUDIO, SDK_DE_STUDIO), "darwin")).toEqual({
      JAVA_HOME: JAVA_DE_STUDIO,
      ANDROID_HOME: SDK_DE_STUDIO,
    });
  });

  it("si faltan, dice qué variable hay que poner", () => {
    expect(() => entornoAndroid({}, "/Users/ana", existe(SDK_DE_STUDIO), "darwin")).toThrow(/JAVA_HOME/);
    expect(() => entornoAndroid({}, "/Users/ana", existe(JAVA_DE_STUDIO), "darwin")).toThrow(/ANDROID_HOME/);
  });

  it("si la carpeta indicada no existe, no la cambia por otra a escondidas", () => {
    expect(() => entornoAndroid({ JAVA_HOME: "/no" }, "/Users/ana", existe(JAVA_DE_STUDIO, SDK_DE_STUDIO), "darwin")).toThrow(
      /JAVA_HOME/,
    );
  });
});
