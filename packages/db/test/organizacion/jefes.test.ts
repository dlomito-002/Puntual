import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, crearCentro, crearEmpresa, crearPerfil } from "../apoyo.js";

const violaCheck = { code: "23514" };

async function jefeDe(c: pg.Client, centroId: string): Promise<string | null> {
  const { rows } = await c.query<{ jefe_id: string | null }>("SELECT jefe_id FROM centro_costo WHERE id = $1", [
    centroId,
  ]);
  return rows[0]?.jefe_id ?? null;
}

async function designar(c: pg.Client, centroId: string, jefeId: string | null): Promise<void> {
  await c.query("UPDATE centro_costo SET jefe_id = $1 WHERE id = $2", [jefeId, centroId]);
}

async function autorizadorDe(c: pg.Client, perfilId: string): Promise<string | null> {
  const { rows } = await c.query<{ autorizador: string | null }>("SELECT autorizador_de($1) AS autorizador", [
    perfilId,
  ]);
  return rows[0]?.autorizador ?? null;
}

describe("Jefes de centro y autorizador", () => {
  let c: pg.Client;
  let empresa: string;
  let raiz: string;
  let medio: string;
  let hoja: string;

  beforeAll(async () => {
    c = await conectar();
    empresa = (await crearEmpresa(c)).id;
    raiz = (await crearCentro(c, empresa)).id;
    medio = (await crearCentro(c, empresa, raiz)).id;
    hoja = (await crearCentro(c, empresa, medio)).id;
  });

  afterAll(async () => {
    await c.end();
  });

  describe("RN-05: el jefe debe ser un admin activo de la misma empresa", () => {
    it("RN-05: acepta a un admin activo", async () => {
      const admin = (await crearPerfil(c, empresa, raiz, { rol: "admin" })).id;
      await designar(c, hoja, admin);
      expect(await jefeDe(c, hoja)).toBe(admin);
      await designar(c, hoja, null);
    });

    it("RN-05: rechaza a un empleado", async () => {
      const empleado = (await crearPerfil(c, empresa, raiz)).id;
      await expect(designar(c, hoja, empleado)).rejects.toMatchObject(violaCheck);
    });

    it("RN-05: rechaza a un admin inactivo", async () => {
      const inactivo = (await crearPerfil(c, empresa, raiz, { rol: "admin", activo: false })).id;
      await expect(designar(c, hoja, inactivo)).rejects.toMatchObject(violaCheck);
    });

    it("RN-05: rechaza crear un centro con un jefe que no es admin", async () => {
      const empleado = (await crearPerfil(c, empresa, raiz)).id;
      await expect(crearCentro(c, empresa, raiz, { jefe_id: empleado })).rejects.toMatchObject(violaCheck);
    });

    it("RN-05: dar de baja al jefe lo quita de todos sus centros sin bloquear la baja", async () => {
      const admin = (await crearPerfil(c, empresa, raiz, { rol: "admin" })).id;
      await designar(c, medio, admin);
      await designar(c, hoja, admin);

      await c.query("UPDATE perfil SET activo = false WHERE id = $1", [admin]);

      expect(await jefeDe(c, medio)).toBeNull();
      expect(await jefeDe(c, hoja)).toBeNull();
    });

    it("RN-05: degradar al jefe a empleado lo quita como jefe", async () => {
      const admin = (await crearPerfil(c, empresa, raiz, { rol: "admin" })).id;
      await designar(c, hoja, admin);

      await c.query("UPDATE perfil SET rol = 'empleado' WHERE id = $1", [admin]);

      expect(await jefeDe(c, hoja)).toBeNull();
    });

    it("RN-05: cambiar al jefe de empresa lo quita como jefe sin bloquear el cambio", async () => {
      const otraEmpresa = (await crearEmpresa(c)).id;
      const centroOtra = (await crearCentro(c, otraEmpresa)).id;
      const admin = (await crearPerfil(c, empresa, raiz, { rol: "admin" })).id;
      await designar(c, hoja, admin);

      await c.query("UPDATE perfil SET empresa_id = $1, centro_costo_id = $2 WHERE id = $3", [
        otraEmpresa,
        centroOtra,
        admin,
      ]);

      expect(await jefeDe(c, hoja)).toBeNull();
    });

    it("RN-05: otros cambios del jefe no lo quitan", async () => {
      const admin = (await crearPerfil(c, empresa, raiz, { rol: "admin" })).id;
      await designar(c, hoja, admin);

      await c.query("UPDATE perfil SET nombre_completo = 'Nuevo nombre', centro_costo_id = $1 WHERE id = $2", [
        medio,
        admin,
      ]);

      expect(await jefeDe(c, hoja)).toBe(admin);
      await designar(c, hoja, null);
    });
  });

  describe("RN-04: autorizador de una persona", () => {
    let otra: string;
    let raizOtra: string;
    let hojaOtra: string;

    beforeAll(async () => {
      otra = (await crearEmpresa(c)).id;
      raizOtra = (await crearCentro(c, otra)).id;
      hojaOtra = (await crearCentro(c, otra, raizOtra)).id;
    });

    it("RN-04: es el jefe del propio centro si lo tiene", async () => {
      const jefeHoja = (await crearPerfil(c, otra, raizOtra, { rol: "admin" })).id;
      const jefeRaiz = (await crearPerfil(c, otra, raizOtra, { rol: "admin" })).id;
      await designar(c, hojaOtra, jefeHoja);
      await designar(c, raizOtra, jefeRaiz);
      const persona = (await crearPerfil(c, otra, hojaOtra)).id;

      expect(await autorizadorDe(c, persona)).toBe(jefeHoja);

      await designar(c, hojaOtra, null);
      await designar(c, raizOtra, null);
    });

    it("RN-04: sube al ancestro más cercano con jefe", async () => {
      const jefeRaiz = (await crearPerfil(c, otra, raizOtra, { rol: "admin" })).id;
      await designar(c, raizOtra, jefeRaiz);
      const persona = (await crearPerfil(c, otra, hojaOtra)).id;

      expect(await autorizadorDe(c, persona)).toBe(jefeRaiz);

      await designar(c, raizOtra, null);
    });

    it("RN-04: el jefe de su propio centro tiene como autorizador al de un ancestro, no a sí mismo", async () => {
      const jefeHoja = (await crearPerfil(c, otra, hojaOtra, { rol: "admin" })).id;
      const jefeRaiz = (await crearPerfil(c, otra, raizOtra, { rol: "admin" })).id;
      await designar(c, hojaOtra, jefeHoja);
      await designar(c, raizOtra, jefeRaiz);

      expect(await autorizadorDe(c, jefeHoja)).toBe(jefeRaiz);

      await designar(c, hojaOtra, null);
      await designar(c, raizOtra, null);
    });

    it("RN-04: no hay autorizador si ningún ancestro tiene jefe", async () => {
      const persona = (await crearPerfil(c, otra, hojaOtra)).id;
      expect(await autorizadorDe(c, persona)).toBeNull();
    });

    it("RN-04: una persona inexistente no tiene autorizador", async () => {
      expect(await autorizadorDe(c, "00000000-0000-0000-0000-000000000000")).toBeNull();
    });

    it("RN-04: la app no puede consultar el autorizador directamente", async () => {
      const { rows } = await c.query<{ puede: boolean }>(
        "SELECT has_function_privilege('carrousel_app', 'autorizador_de(uuid)', 'EXECUTE') AS puede",
      );
      expect(rows[0]?.puede).toBe(false);
    });
  });
});
