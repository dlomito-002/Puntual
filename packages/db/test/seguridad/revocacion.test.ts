import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, conectarComoApp, crearCentro, crearEmpresa, crearPerfil, idsVisibles } from "../apoyo.js";
import { CONSULTA_IDS } from "./escenario.js";

/** Cada prueba usa su propia empresa: modifica personas y empresas como superusuario. */
async function empresaConEquipo(su: pg.Client) {
  const empresa = (await crearEmpresa(su)).id;
  const raiz = (await crearCentro(su, empresa)).id;
  const rama = (await crearCentro(su, empresa, raiz)).id;
  const admin = (await crearPerfil(su, empresa, raiz, { rol: "admin" })).id;
  const empleado = (await crearPerfil(su, empresa, rama)).id;
  return { empresa, raiz, rama, admin, empleado };
}

describe("La autorización usa el estado vigente de la persona", () => {
  let su: pg.Client;
  let app: pg.Client;

  beforeAll(async () => {
    su = await conectar();
    app = await conectarComoApp();
  });

  afterAll(async () => {
    await app.end();
    await su.end();
  });

  it("RNF-03: degradar a un admin le quita la lectura del equipo en la siguiente petición", async () => {
    const { admin, empleado } = await empresaConEquipo(su);
    expect(await idsVisibles(app, admin, CONSULTA_IDS.perfil)).toContain(empleado);

    await su.query("UPDATE perfil SET rol = 'empleado' WHERE id = $1", [admin]);

    expect(await idsVisibles(app, admin, CONSULTA_IDS.perfil)).toEqual([admin]);
  });

  it("RP-03: trasladar a un admin cambia su alcance en la siguiente petición", async () => {
    const { empresa, rama, admin, empleado } = await empresaConEquipo(su);
    const otraRama = (await crearCentro(su, empresa)).id;

    await su.query("UPDATE perfil SET centro_costo_id = $1 WHERE id = $2", [otraRama, admin]);

    const vistos = await idsVisibles(app, admin, CONSULTA_IDS.perfil);
    expect(vistos).not.toContain(empleado);
    expect(await idsVisibles(app, admin, CONSULTA_IDS.centro_costo)).not.toContain(rama);
  });

  it("RP-02: un admin inactivo pierde de inmediato toda lectura", async () => {
    const { admin } = await empresaConEquipo(su);
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [admin]);

    for (const consulta of Object.values(CONSULTA_IDS)) {
      expect(await idsVisibles(app, admin, consulta)).toEqual([]);
    }
  });

  it("RN-03: desactivar la empresa corta de inmediato la lectura de todos sus usuarios", async () => {
    const { empresa, admin, empleado } = await empresaConEquipo(su);
    await su.query("UPDATE empresa SET activa = false WHERE id = $1", [empresa]);

    for (const persona of [admin, empleado]) {
      for (const consulta of Object.values(CONSULTA_IDS)) {
        expect(await idsVisibles(app, persona, consulta)).toEqual([]);
      }
    }
  });
});
