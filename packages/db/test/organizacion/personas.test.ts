import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearPerfil, dejarEsperando } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const viola = (constraint: string) => ({ code: "23514", constraint });

interface Cambios {
  rol?: string;
  centro?: string;
  activo?: boolean;
}

describe("Cambiar el rol, el centro o el acceso de una persona (C9)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let app2: pg.Client;
  let otra: pg.Client;
  let e: Escenario;
  let superadmin: string;
  let otroSuperadmin: string;

  beforeAll(async () => {
    [su, app, app2, otra] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp(), conectar()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
    superadmin = (await crearPerfil(su, e.a.empresa, e.a.centros.norte, { rol: "superadmin" })).id;
    otroSuperadmin = (await crearPerfil(su, e.a.empresa, e.a.centros.sur, { rol: "superadmin" })).id;
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), app2.end(), otra.end()]);
  });

  const SQL = "SELECT app_persona_cambiar($1, $2, $3, $4)";
  const valores = (persona: string | null, { rol, centro, activo }: Cambios) => [persona, rol ?? null, centro ?? null, activo ?? null];
  const cambiar = (quien: string | null, persona: string | null, cambios: Cambios, c = app) =>
    comoUsuarioConfirmando(c, quien, () => c.query(SQL, valores(persona, cambios)));
  const leer = async (id: string) =>
    (
      await su.query<{ rol: string; centro: string; activo: boolean; por: string | null; en: Date }>(
        `SELECT rol, centro_costo_id AS centro, activo, actualizado_por AS por, actualizado_en AS en FROM perfil WHERE id = $1`,
        [id],
      )
    ).rows[0];
  const crearSesion = async (persona: string) =>
    su.query("INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES ($1, $2, now() + interval '1 hour')", [
      randomBytes(32),
      persona,
    ]);
  const sesionesDe = async (persona: string) =>
    (await su.query("SELECT 1 FROM sesion WHERE usuario_id = $1", [persona])).rowCount;

  it("un super admin cambia el rol, el centro y el acceso de cualquiera de su empresa, y queda quién fue", async () => {
    const { empSur } = e.a.perfiles;
    await cambiar(superadmin, empSur, { rol: "admin", centro: e.a.centros.norte1, activo: false });
    expect(await leer(empSur)).toMatchObject({ rol: "admin", centro: e.a.centros.norte1, activo: false, por: superadmin });
    expect(await leer(e.a.perfiles.empNorte)).toMatchObject({ rol: "empleado", por: null });
    await cambiar(superadmin, otroSuperadmin, { rol: "empleado" });
    expect(await leer(otroSuperadmin)).toMatchObject({ rol: "empleado", centro: e.a.centros.sur, activo: true });
  });

  it("lo que no se envía se queda como está: dos personas no se pisan lo que no tocaron", async () => {
    const { empSur } = e.a.perfiles;
    await cambiar(superadmin, empSur, { rol: "admin" });
    await cambiar(otroSuperadmin, empSur, { centro: e.a.centros.norte });
    expect(await leer(empSur)).toMatchObject({ rol: "admin", centro: e.a.centros.norte, activo: true });
  });

  it("guardar lo mismo no cuenta como un cambio", async () => {
    const { empSur } = e.a.perfiles;
    const antes = await leer(empSur);
    await cambiar(superadmin, empSur, { rol: "empleado", centro: e.a.centros.sur, activo: true });
    await cambiar(superadmin, empSur, {});
    expect(await leer(empSur)).toEqual(antes);
  });

  it("RP-01 / RP-02: no puede un admin, ni el de la raíz, ni un empleado, ni un super admin de baja, ni nadie sin identidad", async () => {
    const { empNorte1, empNorte, adminNorte, adminRaiz } = e.a.perfiles;
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [superadmin]);
    for (const quien of [adminRaiz, adminNorte, empNorte, empNorte1, superadmin, null]) {
      await expect(cambiar(quien, empNorte1, { rol: "admin" })).rejects.toMatchObject(viola("persona_solo_superadmin"));
    }
    expect(await leer(empNorte1)).toMatchObject({ rol: "empleado" });
  });

  it.each<[string, (x: Escenario) => Cambios]>([
    ["el rol", () => ({ rol: "admin" })],
    ["el centro", (x) => ({ centro: x.a.centros.raiz })],
    ["el acceso", () => ({ activo: false })],
  ])("RN-07: ni un super admin se cambia a sí mismo %s", async (_caso, cambios) => {
    await expect(cambiar(superadmin, superadmin, cambios(e))).rejects.toMatchObject(viola("persona_propia"));
    expect(await leer(superadmin)).toMatchObject({ rol: "superadmin", centro: e.a.centros.norte, activo: true });
  });

  it("RN-01 / RNF-02: ni a alguien de otra empresa, ni a un centro de otra, ni a quien no existe", async () => {
    const { empSur } = e.a.perfiles;
    for (const persona of [e.b.adminB, randomUUID(), null]) {
      await expect(cambiar(superadmin, persona, { activo: false })).rejects.toMatchObject(viola("persona_en_alcance"));
    }
    for (const centro of [e.b.raiz, randomUUID()]) {
      await expect(cambiar(superadmin, empSur, { centro })).rejects.toMatchObject(viola("persona_centro_en_alcance"));
    }
    await expect(cambiar(superadmin, empSur, { rol: "dueño" })).rejects.toMatchObject(viola("perfil_rol_valido"));
    expect(await leer(e.b.adminB)).toMatchObject({ activo: true, por: null });
    expect(await leer(empSur)).toMatchObject({ rol: "empleado", centro: e.a.centros.sur, por: null });
  });

  it("RN-05: al degradar o dar de baja a un jefe, deja de serlo, y trasladarlo no se lo quita", async () => {
    const { adminNorte } = e.a.perfiles;
    const jefe = async () =>
      (await su.query<{ jefe: string | null }>("SELECT jefe_id AS jefe FROM centro_costo WHERE id = $1", [e.a.centros.norte])).rows[0]?.jefe;
    await su.query("UPDATE centro_costo SET jefe_id = $1 WHERE id = $2", [adminNorte, e.a.centros.norte]);
    await cambiar(superadmin, adminNorte, { centro: e.a.centros.sur });
    expect(await jefe()).toBe(adminNorte);
    await cambiar(superadmin, adminNorte, { rol: "empleado" });
    expect(await jefe()).toBeNull();
  });

  it("RN-08: reactivar cierra las sesiones que tuviera antes, y lo demás no", async () => {
    const { empSur } = e.a.perfiles;
    await crearSesion(empSur);
    await crearSesion(superadmin);
    await cambiar(superadmin, empSur, { activo: true });
    await cambiar(superadmin, empSur, { centro: e.a.centros.norte });
    expect(await sesionesDe(empSur)).toBe(1);
    await cambiar(superadmin, empSur, { activo: false });
    expect(await sesionesDe(empSur)).toBe(1);
    await cambiar(superadmin, empSur, { rol: "admin" });
    expect(await sesionesDe(empSur)).toBe(1);
    await cambiar(superadmin, empSur, { activo: true });
    expect(await leer(empSur)).toMatchObject({ rol: "admin", activo: true });
    expect(await sesionesDe(empSur)).toBe(0);
    expect(await sesionesDe(superadmin)).toBe(1);
  });

  it("RN-08: reactivar cierra las sesiones de antes aunque lo haga el sistema", async () => {
    const { empSur } = e.a.perfiles;
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [empSur]);
    await crearSesion(empSur);
    await su.query("UPDATE perfil SET activo = true WHERE id = $1", [empSur]);
    expect(await sesionesDe(empSur)).toBe(0);
  });

  it("reactivar bloquea la cuenta antes que el perfil, como todo lo que toca sus sesiones", async () => {
    const { empSur } = e.a.perfiles;
    await cambiar(superadmin, empSur, { activo: false });
    await su.query("BEGIN");
    await su.query("SELECT 1 FROM cuenta WHERE id = $1 FOR UPDATE", [empSur]);
    const resultado = await dejarEsperando(app, otra, () => cambiar(superadmin, empSur, { activo: true }));
    // Si ya tuviera el perfil, quien tiene la cuenta y lo necesitara se quedaría bloqueado con él.
    await su.query("SELECT 1 FROM perfil WHERE id = $1 FOR UPDATE NOWAIT", [empSur]);
    await su.query("COMMIT");
    await resultado();
    expect(await leer(empSur)).toMatchObject({ activo: true });
  });

  it.each([
    ["se degradan", { rol: "admin" }],
    ["se dan de baja", { activo: false }],
  ])("una empresa no se queda sin super admin: si dos %s a la vez, solo entra el primero", async (_caso, cambios) => {
    await app2.query("BEGIN");
    await app2.query("SELECT set_config('app.usuario_id', $1, true)", [otroSuperadmin]);
    await app2.query(SQL, valores(superadmin, cambios));
    const resultado = await dejarEsperando(app, otra, () => cambiar(superadmin, otroSuperadmin, cambios));
    await app2.query("COMMIT");
    expect(await resultado()).toMatchObject(viola("persona_solo_superadmin"));
    expect(await leer(otroSuperadmin)).toMatchObject({ rol: "superadmin", activo: true });
  });

  it("quien no puede cambiarla no hace esperar a nadie: se le rechaza sin bloquear", async () => {
    const { empNorte1, adminNorte } = e.a.perfiles;
    await su.query("BEGIN");
    await su.query("SELECT 1 FROM perfil WHERE id = $1 FOR UPDATE", [empNorte1]);
    await expect(cambiar(adminNorte, empNorte1, { activo: false })).rejects.toMatchObject(viola("persona_solo_superadmin"));
    await su.query("ROLLBACK");
  });

  it("RP-01: solo se cambia con la función, que PUBLIC no puede ejecutar", async () => {
    await expect(
      comoUsuario(app, superadmin, (c) => c.query("UPDATE perfil SET activo = false WHERE id = $1", [e.a.perfiles.empSur])),
    ).rejects.toMatchObject({ code: "42501" });
    const { rows } = await su.query(
      `SELECT has_function_privilege('public', oid, 'EXECUTE') AS publico,
              has_function_privilege('carrousel_app', oid, 'EXECUTE') AS app
         FROM pg_proc
        WHERE proname IN ('app_persona_cambiar', 'app_lectores_de_perfil', 'perfil_avisar_cambio', 'perfil_cerrar_sesiones',
                          'persona_exigir_cambio')
        ORDER BY proname`,
    );
    expect(rows).toEqual([
      { publico: false, app: true },
      { publico: false, app: true },
      { publico: false, app: false },
      { publico: false, app: false },
      { publico: false, app: false },
    ]);
  });
});
