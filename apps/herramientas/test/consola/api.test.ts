import { describe, expect, it } from "vitest";
import { direccionDe } from "../../src/consola/api.js";

describe("Dirección de una ruta de la API", () => {
  it("cuelga de /api en el origen de la app, con su consulta", () => {
    expect(direccionDe("https://app.ejemplo.com", "/yo")?.href).toBe("https://app.ejemplo.com/api/yo");
    expect(direccionDe("http://localhost:5173", "/solicitudes/reporte?desde=2026-12-01")?.href).toBe(
      "http://localhost:5173/api/solicitudes/reporte?desde=2026-12-01",
    );
    expect(direccionDe("https://app.ejemplo.com", "/")?.href).toBe("https://app.ejemplo.com/api/");
  });

  it("no deja salir de /api ni ir a otro sitio", () => {
    for (const ruta of ["/..", "/../yo", "/equipo/../../yo", "/%2e%2e/yo", "/%2E%2e/yo", "@otro-sitio.invalid/yo", ".otro-sitio.invalid/yo"]) {
      expect({ ruta, direccion: direccionDe("https://app.ejemplo.com", ruta) }).toEqual({ ruta, direccion: null });
    }
    // Volver a /api por otro camino es la misma ruta.
    expect(direccionDe("https://app.ejemplo.com", "/equipo/../yo")?.href).toBe("https://app.ejemplo.com/api/yo");
  });
});
