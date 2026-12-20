import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, dejarEsperando } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const viola = (constraint: string) => ({ code: "23514", constraint });

describe("Configuración de la empresa (C7)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectar()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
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

  it("un admin cambia la zona horaria y el umbral de GPS de su empresa, y queda quién fue", async () => {
    await configurar(e.a.perfiles.adminRaiz, "America/Mexico_City", 50);
    expect(await leer()).toMatchObject({ zona: "America/Mexico_City", precision: 50, por: e.a.perfiles.adminRaiz });
    expect(await leer(e.b.empresa)).toMatchObject({ zona: "America/Guatemala", precision: 100, por: null });
  });

  it("doc 03: puede cualquier admin de la empresa, no solo el de la raíz", async () => {
    await configurar(e.a.perfiles.adminNorte, "America/Bogota", null);
    expect(await leer()).toMatchObject({ zona: "America/Bogota" });
  });

  it("lo que no se envía se queda como está: dos admins no se pisan lo que no tocaron", async () => {
    await configurar(e.a.perfiles.adminRaiz, "America/Bogota", null);
    await configurar(e.a.perfiles.adminNorte, null, 10);
    expect(await leer()).toMatchObject({ zona: "America/Bogota", precision: 10 });
  });

  it("guardar lo mismo no cuenta como un cambio", async () => {
    const { adminRaiz, adminNorte } = e.a.perfiles;
    await configurar(adminRaiz, "America/Bogota", 1000);
    const antes = await leer();
    await configurar(adminNorte, "America/Bogota", 1000);
    await configurar(adminNorte, null, null);
    expect(await leer()).toEqual(antes);
  });

  it.each(["Marte/Olympus", "america/guatemala", "-06:00", ""])("rechaza la zona «%s»", async (zona) => {
    await expect(configurar(e.a.perfiles.adminRaiz, zona, 50)).rejects.toMatchObject(viola("empresa_zona_horaria_valida"));
    expect(await leer()).toMatchObject({ zona: "America/Guatemala", precision: 100 });
  });

  it.each([9, 1001])("rechaza un umbral de %i m", async (precision) => {
    await expect(configurar(e.a.perfiles.adminRaiz, "America/Bogota", precision)).rejects.toMatchObject({ code: "23514" });
    expect(await leer()).toMatchObject({ zona: "America/Guatemala", precision: 100 });
  });

  it("RP-01 / RP-02: no puede un empleado, ni un admin de baja, ni nadie sin identidad", async () => {
    const { empNorte, adminNorte } = e.a.perfiles;
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [adminNorte]);
    for (const quien of [empNorte, adminNorte, null]) {
      await expect(configurar(quien, "America/Bogota", null)).rejects.toMatchObject(viola("empresa_solo_admin"));
    }
    expect(await leer()).toMatchObject({ zona: "America/Guatemala" });
  });

  it.each([
    ["lo degradan", "rol = 'empleado'"],
    ["le dan de baja", "activo = false"],
  ])("RP-02 / RP-03: si mientras guarda %s, no entra", async (_caso, cambio) => {
    const { adminNorte } = e.a.perfiles;
    await su.query("BEGIN");
    await su.query(`UPDATE perfil SET ${cambio} WHERE id = $1`, [adminNorte]);
    const resultado = await dejarEsperando(app, otra, () => configurar(adminNorte, "America/Bogota", null));
    await su.query("COMMIT");
    expect(await resultado()).toMatchObject(viola("empresa_solo_admin"));
  });

  it("RP-01: solo se cambia con la función, que PUBLIC no puede ejecutar", async () => {
    await expect(
      comoUsuario(app, e.a.perfiles.adminRaiz, (c) => c.query("UPDATE empresa SET zona_horaria = 'America/Bogota'")),
    ).rejects.toMatchObject({ code: "42501" });
    const { rows } = await su.query(
      `SELECT has_function_privilege('public', oid, 'EXECUTE') AS p FROM pg_proc
        WHERE proname IN ('app_empresa_configurar', 'app_lectores_de_empresa', 'empresa_avisar_cambio')`,
    );
    expect(rows).toEqual([{ p: false }, { p: false }, { p: false }]);
  });
});
