import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, conectarComoApp, idsVisibles } from "../apoyo.js";
import { CONSULTA_IDS, crearEscenario, ordenar, type Escenario } from "./escenario.js";

describe("Lectura por fila (RLS) según el doc 03", () => {
  let su: pg.Client;
  let app: pg.Client;
  let e: Escenario;

  beforeAll(async () => {
    su = await conectar();
    app = await conectarComoApp();
    e = await crearEscenario(su);
  });

  afterAll(async () => {
    await app.end();
    await su.end();
  });

  describe("RP-01: cerrado por defecto", () => {
    it.each(Object.entries(CONSULTA_IDS))("sin identidad no se lee nada de %s", async (_tabla, consulta) => {
      expect(await idsVisibles(app, null, consulta)).toEqual([]);
    });

    it("RP-01: un identificador que no es de ningún perfil no ve nada", async () => {
      const desconocido = "00000000-0000-4000-8000-000000000000";
      expect(await idsVisibles(app, desconocido, CONSULTA_IDS.empresa)).toEqual([]);
    });

    it("RP-01: un identificador mal formado se rechaza", async () => {
      await expect(idsVisibles(app, "no-es-uuid", CONSULTA_IDS.empresa)).rejects.toMatchObject({ code: "22P02" });
    });
  });

  describe("RN-01 / RNF-02: aislamiento entre empresas", () => {
    it.each(Object.entries(CONSULTA_IDS))("un admin de B no ve filas de A en %s", async (_tabla, consulta) => {
      const vistos = await idsVisibles(app, e.b.adminB, consulta);
      const deA = await idsVisibles(app, e.a.perfiles.adminRaiz, consulta);
      expect(deA.length).toBeGreaterThan(0);
      expect(vistos.filter((id) => deA.includes(id))).toEqual([]);
    });

    it("cada persona ve solo su empresa", async () => {
      expect(await idsVisibles(app, e.a.perfiles.empSur, CONSULTA_IDS.empresa)).toEqual([e.a.empresa]);
      expect(await idsVisibles(app, e.b.adminB, CONSULTA_IDS.empresa)).toEqual([e.b.empresa]);
    });

    it("el catálogo de puestos es el de la propia empresa", async () => {
      expect(await idsVisibles(app, e.a.perfiles.empSur, CONSULTA_IDS.puesto)).toEqual([e.a.puesto]);
    });
  });

  describe("Perfiles", () => {
    it.each(["empNorte", "empNorte1"] as const)("un empleado (%s) solo ve su propio perfil, aunque tenga gente debajo", async (persona) => {
      const yo = e.a.perfiles[persona];
      expect(await idsVisibles(app, yo, CONSULTA_IDS.perfil)).toEqual([yo]);
    });

    it("un admin ve su subárbol, no las ramas hermanas ni los ancestros", async () => {
      const { adminNorte, empNorte, empNorte1 } = e.a.perfiles;
      expect(await idsVisibles(app, adminNorte, CONSULTA_IDS.perfil)).toEqual(ordenar([adminNorte, empNorte, empNorte1]));
    });

    it("un admin de la raíz ve a toda la empresa", async () => {
      expect(await idsVisibles(app, e.a.perfiles.adminRaiz, CONSULTA_IDS.perfil)).toEqual(
        ordenar(Object.values(e.a.perfiles)),
      );
    });
  });

  describe("Centros de costo", () => {
    it("un admin ve su subárbol y los CECO habilitados en sus parques", async () => {
      const { norte, norte1, extra } = e.a.centros;
      expect(await idsVisibles(app, e.a.perfiles.adminNorte, CONSULTA_IDS.centro_costo)).toEqual(
        ordenar([norte, norte1, extra]),
      );
    });

    it("un empleado ve su centro y los CECO habilitados en los parques de su alcance", async () => {
      const { norte1, extra } = e.a.centros;
      expect(await idsVisibles(app, e.a.perfiles.empNorte1, CONSULTA_IDS.centro_costo)).toEqual(
        ordenar([norte1, extra]),
      );
    });

    it("un empleado sin parques asignados solo ve su centro, no los de los parques de su subárbol", async () => {
      expect(await idsVisibles(app, e.a.perfiles.empNorte, CONSULTA_IDS.centro_costo)).toEqual([e.a.centros.norte]);
    });

    it("un empleado de un CECO adicional ve los CECO habilitados en ese parque", async () => {
      const { norte1, extra } = e.a.centros;
      expect(await idsVisibles(app, e.a.perfiles.empExtra, CONSULTA_IDS.centro_costo)).toEqual(
        ordenar([norte1, extra]),
      );
    });

    it("un admin de la raíz ve todo el árbol", async () => {
      expect(await idsVisibles(app, e.a.perfiles.adminRaiz, CONSULTA_IDS.centro_costo)).toEqual(
        ordenar(Object.values(e.a.centros)),
      );
    });
  });

  describe("Parques y CECO por parque", () => {
    it.each([
      ["empNorte1", ["pqNorte1"]],
      ["empNorte", []],
      ["empExtra", ["pqNorte1"]],
      ["adminNorte", ["pqNorte1"]],
      ["empSur", ["pqSur"]],
      ["adminRaiz", ["pqNorte1", "pqSur"]],
    ] as const)("%s ve los parques de su alcance (empleado: los asignados a su CECO; admin: su subárbol)", async (persona, parques) => {
      const esperados = ordenar(parques.map((p) => e.a.parques[p]));
      expect(await idsVisibles(app, e.a.perfiles[persona], CONSULTA_IDS.parque)).toEqual(esperados);
      expect(await idsVisibles(app, e.a.perfiles[persona], CONSULTA_IDS.parque_centro)).toEqual(esperados);
    });
  });
});
