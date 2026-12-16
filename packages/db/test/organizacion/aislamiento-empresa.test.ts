import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, crearCentro, crearEmpresa, crearParque, crearPerfil, crearPuesto, insertar } from "../apoyo.js";

/**
 * RN-01 / RNF-02: ninguna fila de negocio puede referenciar a otra de una empresa distinta.
 * Se prueba como superusuario: la garantía la dan las claves foráneas compuestas, no los permisos.
 */
describe("RN-01: aislamiento entre empresas por claves foráneas compuestas", () => {
  let c: pg.Client;
  let empresaA: string;
  let empresaB: string;
  let centroA: string;
  let centroB: string;

  beforeAll(async () => {
    c = await conectar();
    empresaA = (await crearEmpresa(c)).id;
    empresaB = (await crearEmpresa(c)).id;
    centroA = (await crearCentro(c, empresaA)).id;
    centroB = (await crearCentro(c, empresaB)).id;
  });

  afterAll(async () => {
    await c.end();
  });

  const violaFk = { code: "23503" };

  it("RN-01: un centro no puede tener un padre de otra empresa", async () => {
    await expect(crearCentro(c, empresaA, centroB)).rejects.toMatchObject(violaFk);
  });

  it("RN-01: un perfil no puede pertenecer a un centro de otra empresa", async () => {
    await expect(crearPerfil(c, empresaA, centroB)).rejects.toMatchObject(violaFk);
  });

  it("RN-01: un perfil no puede tener un puesto de otra empresa", async () => {
    const puestoB = await crearPuesto(c, empresaB);
    await expect(crearPerfil(c, empresaA, centroA, { puesto_id: puestoB.id })).rejects.toMatchObject(violaFk);
  });

  it("RN-01: un parque no puede tener un centro principal de otra empresa", async () => {
    await expect(crearParque(c, empresaA, centroB)).rejects.toMatchObject(violaFk);
  });

  it("RN-01: el jefe de un centro no puede ser de otra empresa", async () => {
    const adminB = await crearPerfil(c, empresaB, centroB, { rol: "admin" });
    await expect(
      c.query("UPDATE centro_costo SET jefe_id = $1 WHERE id = $2", [adminB.id, centroA]),
    ).rejects.toMatchObject(violaFk);
  });

  it("RN-01: un CECO por parque no puede mezclar empresas", async () => {
    const parqueA = await crearParque(c, empresaA, centroA);
    await expect(
      insertar(
        c,
        "parque_centro",
        { empresa_id: empresaA, parque_id: parqueA.id, centro_costo_id: centroB },
        "parque_id",
      ),
    ).rejects.toMatchObject(violaFk);
  });

  it("RN-01: se aceptan referencias dentro de la misma empresa", async () => {
    const puesto = await crearPuesto(c, empresaA);
    const perfil = await crearPerfil(c, empresaA, centroA, { puesto_id: puesto.id });
    const parque = await crearParque(c, empresaA, centroA);
    expect(perfil.id).toBeTruthy();
    expect(parque.id).toBeTruthy();
  });
});
