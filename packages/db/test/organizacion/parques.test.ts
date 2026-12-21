import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearPerfil, dejarEsperando } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const viola = (constraint: string) => ({ code: "23514", constraint });

interface DatosParque {
  codigo?: string | null;
  nombre?: string | null;
  direccion?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  radio?: number | null;
  centro?: string | null;
}

describe("Parques y sus centros de costo, solo para el super admin (C6)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let app2: pg.Client;
  let otra: pg.Client;
  let e: Escenario;
  let superadmin: string;

  beforeAll(async () => {
    [su, app, app2, otra] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp(), conectar()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
    superadmin = (await crearPerfil(su, e.a.empresa, e.a.centros.sur, { rol: "superadmin" })).id;
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), app2.end(), otra.end()]);
  });

  const nuevo = (datos: DatosParque = {}): DatosParque => ({
    codigo: `PQ-${randomUUID().slice(0, 8)}`,
    nombre: "Parque Las Flores",
    direccion: "Calzada Roosevelt 12",
    latitud: 14.61,
    longitud: -90.55,
    radio: 150,
    centro: e.a.centros.norte,
    ...datos,
  });
  const valores = ({ codigo, nombre, direccion, latitud, longitud, radio, centro }: DatosParque) => [
    codigo ?? null,
    nombre ?? null,
    direccion ?? null,
    latitud ?? null,
    longitud ?? null,
    radio ?? null,
    centro ?? null,
  ];
  const crear = async (quien: string | null, datos: DatosParque = nuevo(), c = app) =>
    comoUsuarioConfirmando(c, quien, async (x) => {
      const { rows } = await x.query<{ id: string }>("SELECT app_parque_crear($1, $2, $3, $4, $5, $6, $7) AS id", valores(datos));
      return rows[0]?.id ?? "";
    });
  const editar = (quien: string | null, parque: string | null, datos: DatosParque & { activo?: boolean | null }, c = app) =>
    comoUsuarioConfirmando(c, quien, (x) =>
      x.query("SELECT app_parque_editar($1, $2, $3, $4, $5, $6, $7, $8, $9)", [parque, ...valores(datos), datos.activo ?? null]),
    );
  const habilitar = (quien: string | null, parque: string | null, centro: string | null, activo: boolean, c = app) =>
    comoUsuarioConfirmando(c, quien, (x) => x.query("SELECT app_parque_centro_cambiar($1, $2, $3)", [parque, centro, activo]));

  const leer = async (id: string) =>
    (
      await su.query(
        `SELECT empresa_id AS empresa, codigo::text, nombre::text, direccion, latitud::float8 AS latitud,
                longitud::float8 AS longitud, radio_metros AS radio, centro_costo_id AS centro, activo, actualizado_por AS por,
                actualizado_en AS en
           FROM parque WHERE id = $1`,
        [id],
      )
    ).rows[0] as Record<string, unknown> | undefined;
  const centrosDe = async (parque: string) =>
    (
      await su.query<{ centro: string; principal: boolean; activo: boolean }>(
        "SELECT centro_costo_id AS centro, principal, activo FROM parque_centro WHERE parque_id = $1 ORDER BY principal DESC, centro_costo_id",
        [parque],
      )
    ).rows;

  describe("crear un parque", () => {
    it("RN-06: un super admin crea un parque de su empresa con su geocerca, y el sistema habilita su centro principal", async () => {
      const id = await crear(superadmin, nuevo({ codigo: "PQ-FLORES", latitud: 14.6123456, longitud: -90.5512344 }));
      expect(await leer(id)).toMatchObject({
        empresa: e.a.empresa,
        codigo: "PQ-FLORES",
        nombre: "Parque Las Flores",
        direccion: "Calzada Roosevelt 12",
        latitud: 14.612346,
        longitud: -90.551234,
        radio: 150,
        centro: e.a.centros.norte,
        activo: true,
        por: superadmin,
      });
      expect(await centrosDe(id)).toEqual([{ centro: e.a.centros.norte, principal: true, activo: true }]);
    });

    it("la dirección es opcional, y en blanco queda vacía", async () => {
      const id = await crear(superadmin, nuevo({ direccion: null }));
      expect(await leer(id)).toMatchObject({ direccion: null });
      const enBlanco = await crear(superadmin, nuevo({ direccion: "   " }));
      expect(await leer(enBlanco)).toMatchObject({ direccion: null });
    });

    it("el código no se repite en la empresa, sin distinguir mayúsculas; en otra empresa, sí", async () => {
      await crear(superadmin, nuevo({ codigo: "PQ-CENTRAL" }));
      await expect(crear(superadmin, nuevo({ codigo: "pq-central" }))).rejects.toMatchObject({
        code: "23505",
        constraint: "parque_empresa_id_codigo_key",
      });
      const superB = (await crearPerfil(su, e.b.empresa, e.b.raiz, { rol: "superadmin" })).id;
      await expect(crear(superB, nuevo({ codigo: "PQ-CENTRAL", centro: e.b.raiz }))).resolves.toBeTruthy();
    });

    it.each<[string, DatosParque, string]>([
      ["una latitud fuera de rango", { latitud: 90.5 }, "parque_latitud_check"],
      ["una longitud fuera de rango", { longitud: -180.5 }, "parque_longitud_check"],
      ["un radio de 0 m", { radio: 0 }, "parque_radio_metros_check"],
      ["un radio de más de 10 km", { radio: 10_001 }, "parque_radio_metros_check"],
      ["un nombre en blanco", { nombre: "  " }, "parque_nombre_check"],
      ["un código en blanco", { codigo: " " }, "parque_codigo_check"],
    ])("rechaza %s, también saltándose la app", async (_caso, datos, restriccion) => {
      await expect(crear(superadmin, nuevo(datos))).rejects.toMatchObject(viola(restriccion));
    });

    it("sin nombre, código, ubicación, radio o centro no hay parque", async () => {
      for (const falta of ["codigo", "nombre", "latitud", "longitud", "radio", "centro"] as const) {
        await expect(crear(superadmin, nuevo({ [falta]: null }))).rejects.toMatchObject({ code: "23502" });
      }
    });
  });

  describe("editar un parque", () => {
    it("cambia lo que se envía y lo demás se queda como está, y queda quién fue", async () => {
      const { pqSur } = e.a.parques;
      const antes = await leer(pqSur);
      await editar(superadmin, pqSur, { nombre: "Sur renovado", radio: 300 });
      expect(await leer(pqSur)).toMatchObject({ ...antes, nombre: "Sur renovado", radio: 300, por: superadmin, en: expect.any(Date) });
      await editar(superadmin, pqSur, { latitud: -0.5, longitud: 179.25, direccion: "Avenida 4", codigo: "PQ-SUR-2" });
      expect(await leer(pqSur)).toMatchObject({ latitud: -0.5, longitud: 179.25, direccion: "Avenida 4", codigo: "PQ-SUR-2", radio: 300 });
    });

    it("una dirección vacía borra la que había", async () => {
      const { pqSur } = e.a.parques;
      await editar(superadmin, pqSur, { direccion: "Avenida 4" });
      await editar(superadmin, pqSur, { direccion: "" });
      expect(await leer(pqSur)).toMatchObject({ direccion: null });
    });

    it("guardar lo mismo no cuenta como un cambio", async () => {
      const { pqSur } = e.a.parques;
      // La columna guarda 6 decimales: una séptima cifra no es un cambio.
      const mismos = { codigo: "PQ-SUR-2", nombre: "Sur", direccion: "Avenida 4", latitud: 14.6123456, longitud: -90.5, radio: 200 };
      await editar(superadmin, pqSur, mismos);
      const antes = await leer(pqSur);
      await editar(superadmin, pqSur, { ...mismos, activo: true, centro: e.a.centros.sur });
      await editar(superadmin, pqSur, {});
      expect(await leer(pqSur)).toEqual(antes);
    });

    it("editar sin cambiar el principal no toca sus centros ni hace esperar a quien pide horas extras allí", async () => {
      const { pqSur } = e.a.parques;
      const antes = await centrosDe(pqSur);
      const auditoria = async () =>
        (await su.query("SELECT actualizado_en FROM parque_centro WHERE parque_id = $1", [pqSur])).rows;
      const sello = await auditoria();
      // Lo que bloquea una solicitud que se está creando: su centro y, por la clave foránea, el parque.
      await otra.query("BEGIN");
      await otra.query("SELECT 1 FROM parque_centro WHERE parque_id = $1 FOR SHARE", [pqSur]);
      await otra.query("SELECT 1 FROM parque WHERE id = $1 FOR KEY SHARE", [pqSur]);
      await editar(superadmin, pqSur, { nombre: "Sur renovado", radio: 250, activo: false }, app2);
      await otra.query("COMMIT");
      expect(await centrosDe(pqSur)).toEqual(antes);
      expect(await auditoria()).toEqual(sello);
    });

    it("cambiar el principal y el código mientras se crea una solicitud no se interbloquea: espera y termina", async () => {
      const { pqSur } = e.a.parques;
      await su.query("BEGIN");
      await su.query("SELECT 1 FROM parque_centro WHERE parque_id = $1 AND principal FOR SHARE", [pqSur]);
      const resultado = await dejarEsperando(app2, otra, () =>
        editar(superadmin, pqSur, { codigo: "PQ-SUR-NUEVO", centro: e.a.centros.norte }, app2),
      );
      await su.query("SELECT 1 FROM parque WHERE id = $1 FOR KEY SHARE", [pqSur]);
      await su.query("COMMIT");
      expect(await resultado()).toMatchObject({ rowCount: 1 });
      expect(await leer(pqSur)).toMatchObject({ codigo: "PQ-SUR-NUEVO", centro: e.a.centros.norte });
    });

    it("RN-17: un parque desactivado deja de ofrecerse para entrar, y al reactivarlo vuelve", async () => {
      const { pqSur } = e.a.parques;
      const parquesPara = (persona: string) =>
        comoUsuario(app2, persona, async (c) => (await c.query<{ id: string }>("SELECT id FROM parque WHERE activo")).rows.map((r) => r.id));
      await editar(superadmin, pqSur, { activo: false });
      expect(await parquesPara(e.a.perfiles.empSur)).toEqual([]);
      expect(await leer(pqSur)).toMatchObject({ activo: false });
      await editar(superadmin, pqSur, { activo: true });
      expect(await parquesPara(e.a.perfiles.empSur)).toEqual([pqSur]);
    });

    it("RN-06: cambiar el centro principal deja el anterior desactivado, sin borrarlo, y reactiva el nuevo si ya estaba", async () => {
      const { pqNorte1 } = e.a.parques;
      const { norte1, extra, sur } = e.a.centros;
      await habilitar(superadmin, pqNorte1, extra, false);
      await editar(superadmin, pqNorte1, { centro: extra });
      expect(await centrosDe(pqNorte1)).toEqual([
        { centro: extra, principal: true, activo: true },
        { centro: norte1, principal: false, activo: false },
      ]);
      await editar(superadmin, pqNorte1, { centro: sur });
      expect(await centrosDe(pqNorte1)).toContainEqual({ centro: sur, principal: true, activo: true });
      expect((await centrosDe(pqNorte1)).filter((c) => c.activo)).toHaveLength(1);
    });
  });

  describe("centros de costo de un parque (C6)", () => {
    it("añade un centro adicional, lo desactiva y lo vuelve a activar, sin borrarlo nunca (RN-06)", async () => {
      const { pqSur } = e.a.parques;
      const { sur, norte } = e.a.centros;
      await habilitar(superadmin, pqSur, norte, true);
      expect(await centrosDe(pqSur)).toContainEqual({ centro: norte, principal: false, activo: true });
      await habilitar(superadmin, pqSur, norte, false);
      expect(await centrosDe(pqSur)).toContainEqual({ centro: norte, principal: false, activo: false });
      await habilitar(superadmin, pqSur, norte, true);
      expect(await centrosDe(pqSur)).toEqual([
        { centro: sur, principal: true, activo: true },
        { centro: norte, principal: false, activo: true },
      ]);
    });

    it("desactivar un centro que no estaba no lo añade", async () => {
      const { pqSur } = e.a.parques;
      await habilitar(superadmin, pqSur, e.a.centros.norte, false);
      expect(await centrosDe(pqSur)).toEqual([{ centro: e.a.centros.sur, principal: true, activo: true }]);
    });

    it("sin decir si se activa o se desactiva, no cambia nada", async () => {
      const { pqNorte1 } = e.a.parques;
      const antes = await centrosDe(pqNorte1);
      await comoUsuarioConfirmando(app, superadmin, (x) =>
        x.query("SELECT app_parque_centro_cambiar($1, $2, NULL)", [pqNorte1, e.a.centros.extra]),
      );
      expect(await centrosDe(pqNorte1)).toEqual(antes);
    });

    it("RN-06: el principal no se desactiva desde aquí, y activarlo no cambia nada", async () => {
      const { pqSur } = e.a.parques;
      await expect(habilitar(superadmin, pqSur, e.a.centros.sur, false)).rejects.toMatchObject(viola("parque_centro_principal_activo"));
      await habilitar(superadmin, pqSur, e.a.centros.sur, true);
      expect(await centrosDe(pqSur)).toEqual([{ centro: e.a.centros.sur, principal: true, activo: true }]);
    });

    it("al desactivar un centro, su gente deja de ver el parque y ya no puede entrar en él", async () => {
      const { pqNorte1 } = e.a.parques;
      const { empExtra } = e.a.perfiles;
      await habilitar(superadmin, pqNorte1, e.a.centros.extra, false);
      const entrar = comoUsuario(app2, empExtra, (c) => c.query("SELECT app_jornada_entrar($1, 14.6349, -90.5069, 5)", [pqNorte1]));
      await expect(entrar).rejects.toMatchObject(viola("jornada_parque_en_alcance"));
    });

    it("quien entra mientras le quitan el centro espera y usa el resultado: el parque se bloquea antes que sus centros", async () => {
      const { pqNorte1 } = e.a.parques;
      const { empExtra } = e.a.perfiles;
      await app2.query("BEGIN");
      await app2.query("SELECT set_config('app.usuario_id', $1, true)", [superadmin]);
      await app2.query("SELECT app_parque_centro_cambiar($1, $2, false)", [pqNorte1, e.a.centros.extra]);
      const resultado = await dejarEsperando(app, otra, () =>
        comoUsuario(app, empExtra, (c) => c.query("SELECT app_jornada_entrar($1, 14.6349, -90.5069, 5)", [pqNorte1])),
      );
      await app2.query("COMMIT");
      expect(await resultado()).toMatchObject(viola("jornada_parque_en_alcance"));
    });
  });

  describe("quién puede", () => {
    it("RP-01 / RP-02: no puede un admin, ni el de la raíz, ni un empleado, ni un super admin de baja, ni nadie sin identidad", async () => {
      const { adminRaiz, adminNorte, empNorte1 } = e.a.perfiles;
      const { pqNorte1 } = e.a.parques;
      const deBaja = (await crearPerfil(su, e.a.empresa, e.a.centros.raiz, { rol: "superadmin", activo: false })).id;
      const antes = { parque: await leer(pqNorte1), centros: await centrosDe(pqNorte1) };
      for (const quien of [adminRaiz, adminNorte, empNorte1, deBaja, null]) {
        await expect(crear(quien)).rejects.toMatchObject(viola("parque_solo_superadmin"));
        await expect(editar(quien, pqNorte1, { nombre: "Otro" })).rejects.toMatchObject(viola("parque_solo_superadmin"));
        await expect(habilitar(quien, pqNorte1, e.a.centros.sur, true)).rejects.toMatchObject(viola("parque_solo_superadmin"));
        await expect(habilitar(quien, pqNorte1, e.a.centros.extra, false)).rejects.toMatchObject(viola("parque_solo_superadmin"));
      }
      expect({ parque: await leer(pqNorte1), centros: await centrosDe(pqNorte1) }).toEqual(antes);
    });

    it("RN-03: tampoco un super admin de una empresa desactivada", async () => {
      await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.a.empresa]);
      await expect(crear(superadmin)).rejects.toMatchObject(viola("parque_solo_superadmin"));
      await expect(editar(superadmin, e.a.parques.pqSur, { nombre: "Otro" })).rejects.toMatchObject(viola("parque_solo_superadmin"));
    });

    it("RN-01: ni un parque de otra empresa, ni uno que no existe, ni un centro de otra empresa", async () => {
      const { pqB, raiz: raizB } = e.b;
      const { pqSur } = e.a.parques;
      for (const parque of [pqB, randomUUID(), null]) {
        await expect(editar(superadmin, parque, { activo: false })).rejects.toMatchObject(viola("parque_en_alcance"));
        await expect(habilitar(superadmin, parque, e.a.centros.norte, true)).rejects.toMatchObject(viola("parque_en_alcance"));
      }
      for (const centro of [raizB, randomUUID()]) {
        await expect(crear(superadmin, nuevo({ centro }))).rejects.toMatchObject(viola("parque_centro_en_alcance"));
        await expect(editar(superadmin, pqSur, { centro })).rejects.toMatchObject(viola("parque_centro_en_alcance"));
        await expect(habilitar(superadmin, pqSur, centro, true)).rejects.toMatchObject(viola("parque_centro_en_alcance"));
      }
      await expect(habilitar(superadmin, pqSur, null, true)).rejects.toMatchObject(viola("parque_centro_en_alcance"));
      expect(await leer(pqB)).toMatchObject({ activo: true, por: null });
      expect(await centrosDe(pqSur)).toEqual([{ centro: e.a.centros.sur, principal: true, activo: true }]);
    });

    it.each([
      ["crea", (quien: string) => crear(quien, nuevo(), app2)],
      ["edita", (quien: string, x: Escenario) => editar(quien, x.a.parques.pqSur, { radio: 500 }, app2)],
      ["habilita centros", (quien: string, x: Escenario) => habilitar(quien, x.a.parques.pqSur, x.a.centros.norte, true, app2)],
    ])("permiso vigente: si lo degradan mientras %s, no lo termina", async (_caso, accion) => {
      await su.query("BEGIN");
      await su.query("UPDATE perfil SET rol = 'admin' WHERE id = $1", [superadmin]);
      const resultado = await dejarEsperando(app2, otra, () => accion(superadmin, e));
      await su.query("COMMIT");
      expect(await resultado()).toMatchObject(viola("parque_solo_superadmin"));
      expect(await centrosDe(e.a.parques.pqSur)).toHaveLength(1);
    });

    it("una vez comprobado su permiso, nadie se lo cambia hasta que termina", async () => {
      await app2.query("BEGIN");
      await app2.query("SELECT set_config('app.usuario_id', $1, true)", [superadmin]);
      await app2.query("SELECT app_parque_editar($1, NULL, 'Otro', NULL, NULL, NULL, NULL, NULL, NULL)", [e.a.parques.pqSur]);
      await expect(otra.query("SELECT 1 FROM perfil WHERE id = $1 FOR NO KEY UPDATE NOWAIT", [superadmin])).rejects.toMatchObject({
        code: "55P03",
      });
      await app2.query("ROLLBACK");
    });

    it("quien no puede no hace esperar a nadie: se le rechaza sin bloquear", async () => {
      await su.query("BEGIN");
      await su.query("SELECT 1 FROM parque WHERE id = $1 FOR UPDATE", [e.a.parques.pqSur]);
      await expect(editar(e.a.perfiles.adminRaiz, e.a.parques.pqSur, { radio: 1 })).rejects.toMatchObject(viola("parque_solo_superadmin"));
      await expect(habilitar(e.a.perfiles.adminRaiz, e.a.parques.pqSur, e.a.centros.norte, true)).rejects.toMatchObject(
        viola("parque_solo_superadmin"),
      );
      await su.query("ROLLBACK");
    });

    it("RP-01: solo se escribe con las funciones, que PUBLIC no puede ejecutar", async () => {
      const directo = [
        ["UPDATE parque SET radio_metros = 1 WHERE id = $1", [e.a.parques.pqSur]],
        ["UPDATE parque_centro SET activo = false WHERE parque_id = $1", [e.a.parques.pqNorte1]],
        [
          "INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, centro_costo_id) VALUES ($1, 'X', 'X', 0, 0, $2)",
          [e.a.empresa, e.a.centros.sur],
        ],
      ] as const;
      for (const [sql, params] of directo) {
        await expect(comoUsuario(app, superadmin, (c) => c.query(sql, [...params]))).rejects.toMatchObject({ code: "42501" });
      }
      const { rows } = await su.query(
        `SELECT proname AS nombre, has_function_privilege('public', oid, 'EXECUTE') AS publico,
                has_function_privilege('carrousel_app', oid, 'EXECUTE') AS app
           FROM pg_proc
          WHERE proname IN ('app_parque_crear', 'app_parque_editar', 'app_parque_centro_cambiar', 'app_lectores_de_centro',
                            'parque_exigir_superadmin', 'parque_exigir_centro', 'parque_avisar_cambio', 'parque_centro_avisar_cambio')
          ORDER BY proname`,
      );
      expect(rows).toEqual([
        { nombre: "app_lectores_de_centro", publico: false, app: true },
        { nombre: "app_parque_centro_cambiar", publico: false, app: true },
        { nombre: "app_parque_crear", publico: false, app: true },
        { nombre: "app_parque_editar", publico: false, app: true },
        { nombre: "parque_avisar_cambio", publico: false, app: false },
        { nombre: "parque_centro_avisar_cambio", publico: false, app: false },
        { nombre: "parque_exigir_centro", publico: false, app: false },
        { nombre: "parque_exigir_superadmin", publico: false, app: false },
      ]);
    });
  });
});
