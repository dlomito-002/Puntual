// Solo este archivo: Node carga la configuración de Vite sin compilar y no resuelve los `.js` del índice.
import { ID_APP } from "@carrousel/esquemas/enlaces";
import type { Plugin } from "vite";

/** SHA-256 del certificado: `apksigner` lo escribe seguido, y `keytool` y Google Play, con dos puntos entre bytes. */
const HUELLA = /^([0-9A-F]{64}|[0-9A-F]{2}(:[0-9A-F]{2}){31})$/;

/** Android solo la reconoce en mayúsculas y con dos puntos. */
const conDosPuntos = (huella: string): string => huella.replaceAll(":", "").match(/../g)?.join(":") ?? "";

/**
 * Contenido de `/.well-known/assetlinks.json`: con él, Android comprueba que la APK
 * es nuestra y abre en ella los enlaces de la web sin preguntar. `null` si no hay
 * ninguna firma que reconocer.
 */
export function asociacionApk(huellas: string | undefined): string | null {
  if (!huellas?.trim()) {
    return null;
  }
  const firmas = huellas.split(",").map((huella) => huella.trim().toUpperCase());
  if (!firmas.every((firma) => HUELLA.test(firma))) {
    throw new Error("HUELLAS_APK: cada huella son 32 bytes en hexadecimal, y si hay varias van separadas por comas");
  }
  return JSON.stringify([
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: ID_APP, sha256_cert_fingerprints: firmas.map(conDosPuntos) },
    },
  ]);
}

export const publicarAsociacionApk = (huellas: string | undefined): Plugin => ({
  name: "asociacion-apk",
  apply: "build",
  generateBundle() {
    const source = asociacionApk(huellas);
    if (source !== null) {
      this.emitFile({ type: "asset", fileName: ".well-known/assetlinks.json", source });
    }
  },
});
