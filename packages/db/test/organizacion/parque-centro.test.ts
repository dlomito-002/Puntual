import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, crearCentro, crearEmpresa, crearParque, insertar } from "../apoyo.js";

const violaCheck = { code: "23514" };

interface FilaParqueCentro {
  centro_costo_id: string;
  principal: boolean;
  activo: boolean;
}

async function filasDe(c: pg.Client, parqueId: string): Promise<FilaParqueCentro[]> {
  const { rows } = await c.query<FilaParqueCentro>(
    "SELECT centro_costo_id, principal, activo FROM parque_centro WHERE parque_id = $1 ORDER BY creado_en, centro_costo_id",
    [parqueId],
  );
  return rows;
}

describe("RN-06: CECO principal de cada parque", () => {
  let c: pg.Client;
  let empresa: string;
  let centroA: string;
  let centroB: string;
  let centroC: string;

  beforeAll(async () => {
    c = await conectar();
    empresa = (await crearEmpresa(c)).id;
    centroA = (await crearCentro(c, empresa)).id;
    centroB = (await crearCentro(c, empresa, centroA)).id;
    centroC = (await crearCentro(c, empresa, centroA)).id;
  });

  afterAll(async () => {
    await c.end();
  });

  const habilitar = (parqueId: string, centroId: string, datos: Record<string, unknown> = {}) =>
    insertar(c, "parque_centro", { empresa_id: empresa, parque_id: parqueId, centro_costo_id: centroId, ...datos }, "parque_id");

  it("RN-06: al crear un parque se habilita su centro principal, activo", async () => {
    const parque = (await crearParque(c, empresa, centroA)).id;
    expect(await filasDe(c, parque)).toEqual([{ centro_costo_id: centroA, principal: true, activo: true }]);
  });

  it("RN-06: cambiar el principal desactiva el anterior (sin borrarlo) y habilita el nuevo", async () => {
    const parque = (await crearParque(c, empresa, centroA)).id;

    await c.query("UPDATE parque SET centro_costo_id = $1 WHERE id = $2", [centroB, parque]);

    expect(await filasDe(c, parque)).toEqual([
      { centro_costo_id: centroA, principal: false, activo: false },
      { centro_costo_id: centroB, principal: true, activo: true },
    ]);
  });

  it("RN-06: si el nuevo principal ya estaba habilitado (aunque inactivo), se reutiliza su fila", async () => {
    const parque = (await crearParque(c, empresa, centroA)).id;
    await habilitar(parque, centroC, { activo: false });

    await c.query("UPDATE parque SET centro_costo_id = $1 WHERE id = $2", [centroC, parque]);

    expect(await filasDe(c, parque)).toEqual([
      { centro_costo_id: centroA, principal: false, activo: false },
      { centro_costo_id: centroC, principal: true, activo: true },
    ]);
  });

  it("RN-06: volver al principal anterior lo reactiva", async () => {
    const parque = (await crearParque(c, empresa, centroA)).id;
    await c.query("UPDATE parque SET centro_costo_id = $1 WHERE id = $2", [centroB, parque]);
    await c.query("UPDATE parque SET centro_costo_id = $1 WHERE id = $2", [centroA, parque]);

    const filas = await filasDe(c, parque);
    expect(filas.filter((f) => f.principal)).toEqual([{ centro_costo_id: centroA, principal: true, activo: true }]);
    expect(filas).toHaveLength(2);
  });

  it("RN-06: se pueden habilitar, desactivar y borrar centros adicionales", async () => {
    const parque = (await crearParque(c, empresa, centroA)).id;
    await habilitar(parque, centroB);
    await c.query("UPDATE parque_centro SET activo = false WHERE parque_id = $1 AND centro_costo_id = $2", [
      parque,
      centroB,
    ]);
    await c.query("DELETE FROM parque_centro WHERE parque_id = $1 AND centro_costo_id = $2", [parque, centroB]);

    expect(await filasDe(c, parque)).toEqual([{ centro_costo_id: centroA, principal: true, activo: true }]);
  });

  describe("RN-21: solo la sincronización del sistema toca el principal", () => {
    let parque: string;

    beforeAll(async () => {
      parque = (await crearParque(c, empresa, centroA)).id;
      await habilitar(parque, centroB);
    });

    it("RN-21: no se puede habilitar a mano un segundo principal", async () => {
      await expect(habilitar(parque, centroC, { principal: true })).rejects.toMatchObject(violaCheck);
    });

    it("RN-21: no se puede marcar como principal un adicional", async () => {
      await expect(
        c.query("UPDATE parque_centro SET principal = true WHERE parque_id = $1 AND centro_costo_id = $2", [
          parque,
          centroB,
        ]),
      ).rejects.toMatchObject(violaCheck);
    });

    it("RN-21: no se puede quitar la marca de principal", async () => {
      await expect(
        c.query("UPDATE parque_centro SET principal = false WHERE parque_id = $1 AND principal", [parque]),
      ).rejects.toMatchObject(violaCheck);
    });

    it("RN-06: el principal no se puede desactivar", async () => {
      await expect(
        c.query("UPDATE parque_centro SET activo = false WHERE parque_id = $1 AND principal", [parque]),
      ).rejects.toMatchObject(violaCheck);
    });

    it("RN-21: el principal no se puede mover a otro centro", async () => {
      await expect(
        c.query("UPDATE parque_centro SET centro_costo_id = $1 WHERE parque_id = $2 AND principal", [centroC, parque]),
      ).rejects.toMatchObject(violaCheck);
    });

    it("RN-06: el principal no se puede borrar", async () => {
      await expect(
        c.query("DELETE FROM parque_centro WHERE parque_id = $1 AND principal", [parque]),
      ).rejects.toMatchObject(violaCheck);
    });

    it("RN-06: tras los intentos, sigue habiendo exactamente un principal y coincide con el parque", async () => {
      const { rows } = await c.query<{ n: number; coincide: boolean }>(
        `SELECT count(*)::int AS n, bool_and(pc.centro_costo_id = p.centro_costo_id) AS coincide
           FROM parque_centro pc JOIN parque p ON p.id = pc.parque_id
          WHERE pc.parque_id = $1 AND pc.principal`,
        [parque],
      );
      expect(rows[0]).toEqual({ n: 1, coincide: true });
    });
  });
});
