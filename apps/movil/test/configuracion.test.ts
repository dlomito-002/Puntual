import { describe, expect, it } from "vitest";
import { configuracionCapacitor } from "../src/configuracion.js";

describe("configuración de la APK", () => {
  it("abre la app publicada en URL_APP", () => {
    const { configuracion } = configuracionCapacitor({ URL_APP: "https://app.ejemplo.com" });

    expect(configuracion.server).toEqual({ url: "https://app.ejemplo.com", errorPath: "sin-conexion.html" });
  });

  it("no deja que la app navegue a otros sitios ni use http sin cifrar", () => {
    const { server } = configuracionCapacitor({ URL_APP: "https://app.ejemplo.com" }).configuracion;

    expect(server).not.toHaveProperty("allowNavigation");
    expect(server).not.toHaveProperty("cleartext");
  });

  it.each(["http://localhost:5273", "http://127.0.0.1:5273"])("admite %s para desarrollo", (url) => {
    expect(configuracionCapacitor({ URL_APP: url }).configuracion.server?.url).toBe(url);
  });

  it.each([
    ["falta", undefined],
    ["está vacía", ""],
    ["no es una dirección", "app.ejemplo.com"],
    ["va sin cifrar fuera de la máquina local", "http://app.ejemplo.com"],
    ["lleva una ruta", "https://app.ejemplo.com/inicio"],
    ["acaba en barra", "https://app.ejemplo.com/"],
    ["lleva usuario y contraseña", "https://ana:clave@app.ejemplo.com"],
    ["rompería el script de la página sin conexión", 'https://a"+alert(1)+"'],
    ["usa otro esquema", "file:///etc/hosts"],
  ])("se niega si URL_APP %s", (_caso, url) => {
    expect(() => configuracionCapacitor({ URL_APP: url })).toThrow(/URL_APP/);
  });

  it("apaga los complementos de Capacitor que saltarían la política de contenido", () => {
    const { plugins } = configuracionCapacitor({ URL_APP: "https://app.ejemplo.com" }).configuracion;

    expect(plugins).toMatchObject({ CapacitorHttp: { disabled: true }, CapacitorCookies: { disabled: true } });
  });

  it("no escribe en el registro del teléfono lo que pide la web: el CSV lleva nombres y horas", () => {
    expect(configuracionCapacitor({ URL_APP: "https://app.ejemplo.com" }).configuracion.loggingBehavior).toBe("none");
  });

  it("no abre la app en un WebView que no entiende sus colores", () => {
    expect(configuracionCapacitor({ URL_APP: "https://app.ejemplo.com" }).configuracion.android?.minWebViewVersion).toBe(123);
  });

  it("no enseña la dirección en el error: podría llevar credenciales", () => {
    expect(() => configuracionCapacitor({ URL_APP: "https://ana:clave@app.ejemplo.com" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("clave") }),
    );
  });
});
