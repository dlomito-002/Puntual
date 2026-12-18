import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comoUsuario, conectar, conectarComoApp } from "../apoyo.js";
import { crearEscenario, type Escenario } from "./escenario.js";

const sinPermiso = { code: "42501" };

/** Tablas de infraestructura que no son de negocio. */
const TABLAS_EXCLUIDAS = ["pgmigrations", "spatial_ref_sys"];

describe("RP-01 / RNF-04: la app no tiene permisos de escritura implícitos", () => {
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

  it("RN-07: un empleado no puede cambiarse el rol", async () => {
    const yo = e.a.perfiles.empNorte1;
    await expect(
      comoUsuario(app, yo, (c) => c.query("UPDATE perfil SET rol = 'admin' WHERE id = $1", [yo])),
    ).rejects.toMatchObject(sinPermiso);
  });

  it.each(["empresa_id", "centro_costo_id"])("RN-07: un admin no puede cambiar el %s de nadie", async (campo) => {
    await expect(
      comoUsuario(app, e.a.perfiles.adminRaiz, (c) =>
        c.query(`UPDATE perfil SET ${campo} = $1 WHERE id = $2`, [e.a.centros.sur, e.a.perfiles.empNorte1]),
      ),
    ).rejects.toMatchObject(sinPermiso);
  });

  it.each(["empresa", "centro_costo", "puesto", "perfil", "parque", "parque_centro"])(
    "un admin no puede insertar ni borrar en %s",
    async (tabla) => {
      const admin = e.a.perfiles.adminRaiz;
      await expect(comoUsuario(app, admin, (c) => c.query(`INSERT INTO ${tabla} DEFAULT VALUES`))).rejects.toMatchObject(
        sinPermiso,
      );
      await expect(comoUsuario(app, admin, (c) => c.query(`DELETE FROM ${tabla}`))).rejects.toMatchObject(sinPermiso);
    },
  );

  it("RN-02: un admin no puede mover centros ni designar jefes", async () => {
    await expect(
      comoUsuario(app, e.a.perfiles.adminRaiz, (c) =>
        c.query("UPDATE centro_costo SET jefe_id = $1 WHERE id = $2", [e.a.perfiles.adminRaiz, e.a.centros.raiz]),
      ),
    ).rejects.toMatchObject(sinPermiso);
  });

  it("la app no puede leer ni tocar el registro de migraciones", async () => {
    await expect(comoUsuario(app, null, (c) => c.query("SELECT * FROM pgmigrations"))).rejects.toMatchObject(
      sinPermiso,
    );
  });

  it("la app no puede crear objetos en el esquema", async () => {
    await expect(comoUsuario(app, null, (c) => c.query("CREATE TABLE intrusa (id int)"))).rejects.toMatchObject(
      sinPermiso,
    );
  });
});

describe("RP-01: toda tabla de negocio tiene RLS forzada", () => {
  let su: pg.Client;

  beforeAll(async () => {
    su = await conectar();
  });

  afterAll(async () => {
    await su.end();
  });

  it("RLS activa y forzada en cada tabla del esquema public", async () => {
    const { rows } = await su.query<{ tabla: string; rls: boolean; forzada: boolean }>(
      `SELECT c.relname AS tabla, c.relrowsecurity AS rls, c.relforcerowsecurity AS forzada
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT (c.relname = ANY($1))`,
      [TABLAS_EXCLUIDAS],
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => !r.rls || !r.forzada).map((r) => r.tabla)).toEqual([]);
  });

  it("el rol de la app no es dueño de nada, ni superusuario, ni salta RLS", async () => {
    const { rows } = await su.query(
      `SELECT r.rolsuper, r.rolbypassrls,
              (SELECT count(*) FROM pg_class WHERE relowner = r.oid)::int AS objetos
         FROM pg_roles r WHERE r.rolname = 'carrousel_app'`,
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false, objetos: 0 });
  });
});
