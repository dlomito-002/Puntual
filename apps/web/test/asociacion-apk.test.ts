import { describe, expect, it } from "vitest";
import { asociacionApk } from "../asociacion-apk.js";

const HUELLA = Array.from({ length: 32 }, () => "AB").join(":");
const OTRA = Array.from({ length: 32 }, () => "0F").join(":");

describe("RNF-08: assetlinks.json, con el que Android abre los enlaces en la app", () => {
  it.each([
    ["con dos puntos, como keytool y Google Play", OTRA],
    ["seguida y en minúsculas, como apksigner", OTRA.replaceAll(":", "").toLowerCase()],
  ])("nombra la app y cada firma admitida: %s", (_caso, otra) => {
    expect(JSON.parse(asociacionApk(`${HUELLA}, ${otra}`) ?? "")).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: "com.carrousel.app", sha256_cert_fingerprints: [HUELLA, OTRA] },
      },
    ]);
  });

  it.each([undefined, "", "  "])("sin huellas (%o) no se publica", (huellas) => {
    expect(asociacionApk(huellas)).toBeNull();
  });

  it.each(["AB:CD", HUELLA.replace(":", ""), `${HUELLA},`, `${HUELLA} ${OTRA}`])("se niega con una huella mal escrita: %s", (huellas) => {
    expect(() => asociacionApk(huellas)).toThrow(/HUELLAS_APK/);
  });
});
