import { describe, expect, it } from "vitest";
import { esZonaHoraria } from "../../src/tiempo/zona.js";

describe("C7: zonas horarias con las que se puede calcular", () => {
  it.each(["America/Guatemala", "America/Argentina/Buenos_Aires", "Asia/Kolkata", "UTC"])("acepta %s", (zona) => {
    expect(esZonaHoraria(zona)).toBe(true);
  });

  // Los dos últimos los admite Postgres, pero no son zonas IANA.
  it.each(["", "Marte/Olympus", "posix/America/Guatemala", "localtime"])("rechaza «%s»", (zona) => {
    expect(esZonaHoraria(zona)).toBe(false);
  });
});
