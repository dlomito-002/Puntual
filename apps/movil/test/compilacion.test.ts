import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { huellaDe, planDeCompilacion, rutaApksigner, sinFirma } from "../src/compilacion.js";

const FIRMA = { FIRMA_ALMACEN: "/llaves/carrousel.p12", FIRMA_ALIAS: "carrousel", FIRMA_CLAVE: "clave-larga" };
const HTTPS = "https://app.ejemplo.com";
const existe = () => true;

describe("qué APK se compila", () => {
  it("sin más, la de pruebas, que no necesita firma", () => {
    expect(planDeCompilacion([], {}, "http://localhost:5273", existe)).toEqual({
      firmada: false,
      gradle: ["assembleDebug"],
      apk: "debug/app-debug.apk",
    });
  });

  it("con --firmada, la de repartir, sin dejar la clave en un proceso de Gradle que siga vivo", () => {
    expect(planDeCompilacion(["--firmada"], FIRMA, HTTPS, existe)).toEqual({
      firmada: true,
      gradle: ["--no-daemon", "assembleRelease"],
      apk: "release/app-release.apk",
    });
  });

  it.each(Object.keys(FIRMA))("se niega a firmar sin %s, y lo nombra", (variable) => {
    expect(() => planDeCompilacion(["--firmada"], { ...FIRMA, [variable]: "" }, HTTPS, existe)).toThrow(variable);
    expect(() => planDeCompilacion(["--firmada"], { ...FIRMA, [variable]: undefined }, HTTPS, existe)).toThrow(variable);
  });

  it("el almacén va con la ruta completa: Gradle se lanza desde otra carpeta", () => {
    expect(() => planDeCompilacion(["--firmada"], { ...FIRMA, FIRMA_ALMACEN: "carrousel.p12" }, HTTPS, existe)).toThrow(/ruta completa/);
  });

  it("dice que el almacén no existe antes de compilar", () => {
    expect(() => planDeCompilacion(["--firmada"], FIRMA, HTTPS, () => false)).toThrow(/FIRMA_ALMACEN: no existe/);
  });

  it("no firma con la clave de depuración: la tiene cualquiera", () => {
    expect(() => planDeCompilacion(["--firmada"], { ...FIRMA, FIRMA_ALIAS: "AndroidDebugKey" }, HTTPS, existe)).toThrow(/depuración/);
  });

  it("la de repartir no abre una dirección http: no admite conexiones sin cifrar", () => {
    expect(() => planDeCompilacion(["--firmada"], FIRMA, "http://localhost:5273", existe)).toThrow(/https/);
  });

  it("no enseña la clave en ningún error", () => {
    expect(() => planDeCompilacion(["--firmada"], { ...FIRMA, FIRMA_ALIAS: "" }, HTTPS, existe)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(FIRMA.FIRMA_CLAVE) }),
    );
  });

  it("los datos de la firma solo los recibe Gradle", () => {
    expect(sinFirma({ ...FIRMA, PATH: "/bin" })).toEqual({ PATH: "/bin" });
  });

  it("se niega con una opción que no conoce, en vez de compilar otra cosa", () => {
    expect(() => planDeCompilacion(["--firmado"], FIRMA, HTTPS, existe)).toThrow(/--firmado/);
  });
});

describe("la huella de la firma", () => {
  const HUELLA = "0123456789abcdef".repeat(4);

  it("sale de lo que escribe apksigner, lista para HUELLAS_APK", () => {
    const salida = `Signer #1 certificate DN: CN=Carrousel\nSigner #1 certificate SHA-256 digest: ${HUELLA}\nSigner #1 certificate SHA-1 digest: ${"a".repeat(40)}\n`;
    expect(huellaDe(salida)).toBe(HUELLA);
  });

  it("si no está, falla: la APK podría haber quedado sin firmar", () => {
    expect(() => huellaDe("DOES NOT VERIFY")).toThrow(/firma/);
  });

  it("usa el apksigner de las herramientas más nuevas", () => {
    expect(rutaApksigner("/sdk", ["9.0.0", "37.0.0", "36.1.0", ".DS_Store"])).toBe(join("/sdk/build-tools/37.0.0/lib/apksigner.jar"));
  });

  it("sin herramientas instaladas lo dice", () => {
    expect(() => rutaApksigner("/sdk", [])).toThrow(/build-tools/);
  });
});
