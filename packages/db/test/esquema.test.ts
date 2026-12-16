import { readdir } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { DIRECTORIO_MIGRACIONES, migrar } from "../src/migrar.js";

describe("Fase 0: backend vacío con migraciones", () => {
  let cliente: pg.Client;

  beforeAll(async () => {
    cliente = new pg.Client({ connectionString: inject("urlBaseDatos") });
    await cliente.connect();
  });

  afterAll(async () => {
    await cliente.end();
  });

  it("RNF-12: instala las extensiones que necesita el dominio", async () => {
    const { rows } = await cliente.query<{ extname: string }>(
      "SELECT extname FROM pg_extension ORDER BY extname",
    );
    const nombres = rows.map((r) => r.extname);
    expect(nombres).toEqual(expect.arrayContaining(["btree_gist", "citext", "ltree", "postgis"]));
  });

  it("RNF-12: registra cada migración aplicada", async () => {
    const { rows } = await cliente.query<{ name: string }>("SELECT name FROM pgmigrations");
    expect(rows.map((r) => r.name)).toContain("20261216000000_extensiones");
  });

  it("RNF-12: volver a migrar es idempotente", async () => {
    await expect(migrar(inject("urlBaseDatos"))).resolves.toBeUndefined();
    const archivos = (await readdir(DIRECTORIO_MIGRACIONES)).filter((a) => a.endsWith(".sql"));
    const { rows } = await cliente.query<{ total: string }>("SELECT count(*) AS total FROM pgmigrations");
    expect(Number(rows[0]?.total)).toBe(archivos.length);
  });

  it("rechaza migrar sin URL", async () => {
    await expect(migrar("")).rejects.toThrow("falta la URL");
  });
});
