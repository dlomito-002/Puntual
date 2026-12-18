import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, crearCentro, crearEmpresa, etiqueta, rutaDe } from "../apoyo.js";

const PROFUNDIDAD_MAXIMA = 32; // 31 ancestros + el propio centro (doc 02).

describe("RN-02: árbol de centros de costo", () => {
  let c: pg.Client;
  let empresa: string;

  beforeAll(async () => {
    c = await conectar();
    empresa = (await crearEmpresa(c)).id;
  });

  afterAll(async () => {
    await c.end();
  });

  it("RN-02: el sistema calcula la ruta desde la raíz", async () => {
    const raiz = await crearCentro(c, empresa);
    const hijo = await crearCentro(c, empresa, raiz.id);
    const nieto = await crearCentro(c, empresa, hijo.id);

    expect(raiz.ruta).toBe(etiqueta(raiz.id));
    expect(nieto.ruta).toBe([raiz.id, hijo.id, nieto.id].map(etiqueta).join("."));
  });

  it("RN-02: el cliente no puede escribir la ruta al crear", async () => {
    const raiz = await crearCentro(c, empresa, null, { ruta: "inventada.por.cliente" });
    expect(raiz.ruta).toBe(etiqueta(raiz.id));
  });

  it("RN-02: el cliente no puede cambiar la ruta directamente", async () => {
    const raiz = await crearCentro(c, empresa);
    await expect(
      c.query("UPDATE centro_costo SET ruta = 'otra' WHERE id = $1", [raiz.id]),
    ).rejects.toThrow(/RN-02/);
  });

  it("RN-02: un centro no puede ser su propio padre", async () => {
    const centro = await crearCentro(c, empresa);
    await expect(
      c.query("UPDATE centro_costo SET padre_id = id WHERE id = $1", [centro.id]),
    ).rejects.toThrow(/RN-02/);
  });

  it("RN-02: un centro no puede moverse dentro de su propio subárbol", async () => {
    const raiz = await crearCentro(c, empresa);
    const hijo = await crearCentro(c, empresa, raiz.id);
    const nieto = await crearCentro(c, empresa, hijo.id);
    await expect(
      c.query("UPDATE centro_costo SET padre_id = $1 WHERE id = $2", [nieto.id, raiz.id]),
    ).rejects.toThrow(/RN-02/);
  });

  it("RN-02: al mover un centro se recalcula la ruta de todo su subárbol", async () => {
    const raizA = await crearCentro(c, empresa);
    const raizB = await crearCentro(c, empresa);
    const hijo = await crearCentro(c, empresa, raizA.id);
    const nieto = await crearCentro(c, empresa, hijo.id);

    await c.query("UPDATE centro_costo SET padre_id = $1 WHERE id = $2", [raizB.id, hijo.id]);

    expect(await rutaDe(c, hijo.id)).toBe([raizB.id, hijo.id].map(etiqueta).join("."));
    expect(await rutaDe(c, nieto.id)).toBe([raizB.id, hijo.id, nieto.id].map(etiqueta).join("."));
  });

  it("RN-02: un centro movido a la raíz queda con ruta propia", async () => {
    const raiz = await crearCentro(c, empresa);
    const hijo = await crearCentro(c, empresa, raiz.id);
    await c.query("UPDATE centro_costo SET padre_id = NULL WHERE id = $1", [hijo.id]);
    expect(await rutaDe(c, hijo.id)).toBe(etiqueta(hijo.id));
  });

  it("RN-02: cambiar otros campos no altera la ruta", async () => {
    const raiz = await crearCentro(c, empresa);
    const hijo = await crearCentro(c, empresa, raiz.id);
    await c.query("UPDATE centro_costo SET nombre = 'Renombrado' WHERE id = $1", [hijo.id]);
    expect(await rutaDe(c, hijo.id)).toBe(hijo.ruta);
  });

  it(`RN-02: la profundidad está acotada a ${PROFUNDIDAD_MAXIMA} niveles`, async () => {
    let padre: string | null = null;
    for (let nivel = 0; nivel < PROFUNDIDAD_MAXIMA; nivel++) {
      padre = (await crearCentro(c, empresa, padre)).id;
    }
    await expect(crearCentro(c, empresa, padre)).rejects.toThrow(/RN-02/);
  });

  it("el código de centro es único por empresa sin distinguir mayúsculas", async () => {
    await crearCentro(c, empresa, null, { codigo: "ops-norte" });
    await expect(crearCentro(c, empresa, null, { codigo: "OPS-NORTE" })).rejects.toMatchObject({ code: "23505" });
    const otraEmpresa = (await crearEmpresa(c)).id;
    await expect(crearCentro(c, otraEmpresa, null, { codigo: "OPS-NORTE" })).resolves.toBeTruthy();
  });
});
