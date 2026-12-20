import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuarioConfirmando, conectar, conectarComoApp, crearCuenta, crearPerfil, dejarEsperando, insertar, sufijo } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const viola = (constraint: string) => ({ code: "23514", constraint });
const nuevoEmail = (): string => `vigente-${sufijo()}@ejemplo.test`;

/** RN-07, RP-03: altas e invitaciones se deciden con el permiso de cuando se guardan, no de cuando se pidió. */
describe("Un admin al que cambian mientras resuelve un alta o invita", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;
  let admin: string;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectar()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
    admin = e.a.perfiles.adminNorte;
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  const como = <T extends pg.QueryResultRow>(quien: string, sql: string, params: unknown[]) =>
    comoUsuarioConfirmando(app, quien, async (c) => (await c.query<T>(sql, params)).rows);
  const cambiarA = (c: pg.Client, quien: string, cambio: string) =>
    c.query(`UPDATE perfil SET ${cambio.replace("$sur", `'${e.a.centros.sur}'`)} WHERE id = $1`, [quien]);

  async function altaPendiente() {
    const email = nuevoEmail();
    const { id: cuenta } = await crearCuenta(su, { email, email_verificado_en: new Date() });
    const { id } = await insertar(su, "registro_pendiente", {
      cuenta_id: cuenta,
      empresa_id: e.a.empresa,
      email,
      nombre_completo: "Ana",
      puesto: "Jardinera",
    });
    return { id, cuenta };
  }
  const estadoDeAlta = async (id: string) =>
    (await su.query<{ estado: string }>("SELECT estado FROM registro_pendiente WHERE id = $1", [id])).rows[0]?.estado;
  const aprobar = (id: string) => como(admin, "SELECT app_alta_aprobar($1, $2, NULL)", [id, e.a.centros.norte1]);
  const invitar = (quien: string, email: string, rol = "empleado") =>
    como<{ id: string }>(quien, "SELECT id FROM app_invitacion_crear($1, 'Iván', $2, $3, $4)", [
      email,
      rol,
      e.a.centros.norte1,
      createHash("sha256").update(randomBytes(32)).digest(),
    ]);
  const invitaciones = async (email: string) => (await su.query("SELECT 1 FROM invitacion WHERE email = $1", [email])).rowCount;

  it.each([
    ["le dan de baja", "activo = false", "alta_solo_admin"],
    ["lo degradan", "rol = 'empleado'", "alta_solo_admin"],
    ["lo trasladan a otra rama", "centro_costo_id = $sur", "alta_centro_en_alcance"],
  ])("C2: si mientras aprueba %s, el alta sigue pendiente", async (_caso, cambio, regla) => {
    const { id, cuenta } = await altaPendiente();
    await su.query("BEGIN");
    await su.query("SELECT 1 FROM cuenta WHERE id = $1 FOR UPDATE", [cuenta]);
    const resultado = await dejarEsperando(app, otra, () => aprobar(id));
    await cambiarA(otra, admin, cambio);
    await su.query("COMMIT");
    expect(await resultado()).toMatchObject(viola(regla));
    expect(await estadoDeAlta(id)).toBe("pendiente");
    expect((await su.query("SELECT 1 FROM perfil WHERE id = $1", [cuenta])).rowCount).toBe(0);
  });

  it("C2: si mientras rechaza le dan de baja, el alta sigue pendiente", async () => {
    const { id } = await altaPendiente();
    await su.query("BEGIN");
    await cambiarA(su, admin, "activo = false");
    const resultado = await dejarEsperando(app, otra, () => como(admin, "SELECT app_alta_rechazar($1, 'No')", [id]));
    await su.query("COMMIT");
    expect(await resultado()).toMatchObject(viola("alta_solo_admin"));
    expect(await estadoDeAlta(id)).toBe("pendiente");
  });

  it.each([
    ["le dan de baja", "activo = false", "invitacion_solo_admin"],
    ["lo trasladan a otra rama", "centro_costo_id = $sur", "invitacion_centro_en_alcance"],
  ])("C3: si mientras invita %s, la invitación no nace ni sale el correo", async (_caso, cambio, regla) => {
    const email = nuevoEmail();
    await su.query("BEGIN");
    await su.query("SELECT invitacion_bloquear_correo($1)", [email]);
    const resultado = await dejarEsperando(app, otra, () => invitar(admin, email));
    await cambiarA(otra, admin, cambio);
    await su.query("COMMIT");
    expect(await resultado()).toMatchObject(viola(regla));
    expect(await invitaciones(email)).toBe(0);
  });

  it("C3: si mientras invita a otro super admin deja de serlo, la invitación no nace", async () => {
    const email = nuevoEmail();
    const superadmin = (await crearPerfil(su, e.a.empresa, e.a.centros.raiz, { rol: "superadmin" })).id;
    await su.query("BEGIN");
    await su.query("SELECT invitacion_bloquear_correo($1)", [email]);
    const resultado = await dejarEsperando(app, otra, () => invitar(superadmin, email, "superadmin"));
    await cambiarA(otra, superadmin, "rol = 'admin'");
    await su.query("COMMIT");
    expect(await resultado()).toMatchObject(viola("invitacion_solo_superadmin"));
    expect(await invitaciones(email)).toBe(0);
  });

  it("C3: si mientras anula una invitación le dan de baja, la invitación se queda", async () => {
    const email = nuevoEmail();
    const [invitacion] = await invitar(admin, email);
    await su.query("BEGIN");
    await cambiarA(su, admin, "activo = false");
    const resultado = await dejarEsperando(app, otra, () =>
      como(admin, "SELECT app_invitacion_anular($1) AS hecho", [invitacion?.id]),
    );
    await su.query("COMMIT");
    expect(await resultado()).toEqual([{ hecho: false }]);
    expect(await invitaciones(email)).toBe(1);
  });

  it("RP-03: y una vez comprobado, nadie lo cambia hasta que termina de guardar", async () => {
    const { id } = await altaPendiente();
    const sinEsperar = () => otra.query("SELECT 1 FROM perfil WHERE id = $1 FOR NO KEY UPDATE NOWAIT", [admin]);
    for (const [sql, params] of [
      ["SELECT app_alta_aprobar($1, $2, NULL)", [id, e.a.centros.norte1]],
      ["SELECT app_invitacion_crear($1, 'Iván', 'empleado', $2, $3)", [nuevoEmail(), e.a.centros.norte1, randomBytes(32)]],
    ] as const) {
      await app.query("BEGIN");
      await app.query("SELECT set_config('app.usuario_id', $1, true)", [admin]);
      await app.query(sql, [...params]);
      await expect(sinEsperar()).rejects.toMatchObject({ code: "55P03" });
      await app.query("ROLLBACK");
      await sinEsperar();
    }
  });

  it("quien no puede no se pone a la cola: se le rechaza sin esperar a nadie", async () => {
    const { id, cuenta } = await altaPendiente();
    const email = nuevoEmail();
    await su.query("BEGIN");
    await su.query("SELECT 1 FROM cuenta WHERE id = $1 FOR UPDATE", [cuenta]);
    await su.query("SELECT invitacion_bloquear_correo($1)", [email]);
    admin = e.a.perfiles.empNorte;
    await app.query("SET lock_timeout = '1s'");
    await expect(aprobar(id)).rejects.toMatchObject(viola("alta_solo_admin"));
    await expect(invitar(admin, email)).rejects.toMatchObject(viola("invitacion_solo_admin"));
    await app.query("RESET lock_timeout");
    await su.query("ROLLBACK");
  });

  it("RNF-08: ni la app ni PUBLIC pueden ejecutar las comprobaciones por su cuenta", async () => {
    const { rows } = await su.query(
      `SELECT has_function_privilege('carrousel_app', oid, 'EXECUTE') AS p FROM pg_proc
        WHERE proname IN ('admin_fijar_perfil', 'alta_exigir_permiso', 'invitacion_exigir_permiso')`,
    );
    expect(rows).toEqual([{ p: false }, { p: false }, { p: false }]);
  });
});
