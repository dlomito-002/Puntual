import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearPerfil, dejarEsperando } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const viola = (constraint: string) => ({ code: "23514", constraint });

describe("Configuración de la empresa (C7)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;
  let superadmin: string;
  let otroSuperadmin: string;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectar()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
    superadmin = (await crearPerfil(su, e.a.empresa, e.a.centros.norte, { rol: "superadmin" })).id;
    otroSuperadmin = (await crearPerfil(su, e.a.empresa, e.a.centros.sur, { rol: "superadmin" })).id;
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  const configurar = (quien: string | null, zona: string | null, precision: number | null) =>
    comoUsuarioConfirmando(app, quien, (c) => c.query("SELECT app_empresa_configurar($1, $2)", [zona, precision]));
  const leer = async (empresa = e.a.empresa) =>
    (
      await su.query<{ zona: string; precision: number; por: string | null; en: Date }>(
        `SELECT zona_horaria AS zona, gps_precision_maxima_metros AS precision, actualizado_por AS por, actualizado_en AS en
           FROM empresa WHERE id = $1`,
        [empresa],
      )
    ).rows[0];

  it("un super admin cambia la zona horaria y el umbral de GPS de su empresa, y queda quién fue", async () => {
    await configurar(superadmin, "America/Mexico_City", 50);
    expect(await leer()).toMatchObject({ zona: "America/Mexico_City", precision: 50, por: superadmin });
    expect(await leer(e.b.empresa)).toMatchObject({ zona: "America/Guatemala", precision: 100, por: null });
  });

  it("lo que no se envía se queda como está: dos personas no se pisan lo que no tocaron", async () => {
    await configurar(superadmin, "America/Bogota", null);
    await configurar(otroSuperadmin, null, 10);
    expect(await leer()).toMatchObject({ zona: "America/Bogota", precision: 10 });
  });

  it("guardar lo mismo no cuenta como un cambio", async () => {
    await configurar(superadmin, "America/Bogota", 1000);
    const antes = await leer();
    await configurar(otroSuperadmin, "America/Bogota", 1000);
    await configurar(otroSuperadmin, null, null);
    expect(await leer()).toEqual(antes);
  });

  it.each(["Marte/Olympus", "america/guatemala", "-06:00", ""])("rechaza la zona «%s»", async (zona) => {
    await expect(configurar(superadmin, zona, 50)).rejects.toMatchObject(viola("empresa_zona_horaria_valida"));
    expect(await leer()).toMatchObject({ zona: "America/Guatemala", precision: 100 });
  });

  it.each([9, 1001])("rechaza un umbral de %i m", async (precision) => {
    await expect(configurar(superadmin, "America/Bogota", precision)).rejects.toMatchObject({ code: "23514" });
    expect(await leer()).toMatchObject({ zona: "America/Guatemala", precision: 100 });
  });

  it("RP-01 / RP-02: no puede un admin, ni el de la raíz, ni un empleado, ni un super admin de baja, ni nadie sin identidad", async () => {
    const { empNorte, adminNorte, adminRaiz } = e.a.perfiles;
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [superadmin]);
    for (const quien of [adminRaiz, adminNorte, empNorte, superadmin, null]) {
      await expect(configurar(quien, "America/Bogota", null)).rejects.toMatchObject(viola("empresa_solo_superadmin"));
    }
    expect(await leer()).toMatchObject({ zona: "America/Guatemala" });
  });

  it.each([
    ["lo degradan", "rol = 'admin'"],
    ["le dan de baja", "activo = false"],
  ])("RP-02 / RP-03: si mientras guarda %s, no entra", async (_caso, cambio) => {
    await su.query("BEGIN");
    await su.query(`UPDATE perfil SET ${cambio} WHERE id = $1`, [superadmin]);
    const resultado = await dejarEsperando(app, otra, () => configurar(superadmin, "America/Bogota", null));
    await su.query("COMMIT");
    expect(await resultado()).toMatchObject(viola("empresa_solo_superadmin"));
  });

  it("RP-01: solo se cambia con la función, que PUBLIC no puede ejecutar", async () => {
    await expect(
      comoUsuario(app, superadmin, (c) => c.query("UPDATE empresa SET zona_horaria = 'America/Bogota'")),
    ).rejects.toMatchObject({ code: "42501" });
    const { rows } = await su.query(
      `SELECT has_function_privilege('public', oid, 'EXECUTE') AS p FROM pg_proc
        WHERE proname IN ('app_empresa_configurar', 'app_lectores_de_empresa', 'empresa_avisar_cambio')`,
    );
    expect(rows).toEqual([{ p: false }, { p: false }, { p: false }]);
  });
});
