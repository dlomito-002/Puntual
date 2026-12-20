import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  comoUsuario,
  comoUsuarioConfirmando,
  conectar,
  conectarComoApp,
  crearCuenta,
  crearPerfil,
  dejarEsperando,
  idsVisibles,
  insertar,
  sufijo,
} from "../apoyo.js";
import { abrirJornada, cerrarJornada, lunes } from "../jornadas/jornada-de-prueba.js";
import { CONSULTA_IDS, crearEscenario, type Escenario, ordenar } from "./escenario.js";

const viola = (constraint: string) => ({ code: "23514", constraint });
const HASH = "$argon2id$v=19$m=19456,t=2,p=1$bnVldmFzYWw$bnVldm9oYXNobnVldm9oYXNo";
const nuevoHash = (): Buffer => createHash("sha256").update(randomBytes(32)).digest();
const nuevoEmail = (): string => `super-${sufijo()}@ejemplo.test`;

/** Todo lo que cuelga de una persona o de la empresa. */
const CONSULTAS = {
  ...CONSULTA_IDS,
  jornada: "SELECT id FROM jornada",
  incidencia: "SELECT jornada_id AS id FROM incidencia",
  ajuste_jornada: "SELECT id FROM ajuste_jornada",
  horario: "SELECT DISTINCT empleado_id AS id FROM horario",
  solicitud_horas_extras: "SELECT id FROM solicitud_horas_extras",
  invitacion: "SELECT id FROM invitacion",
  registro_pendiente: "SELECT id FROM registro_pendiente",
} as const;

describe("Super admin: toda su empresa, y solo la suya (doc 03)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;
  /** Su centro es una hoja sin nadie debajo: lo que alcanza no puede venir del subárbol. */
  let superA: string;
  let superB: string;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectar()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
    superA = (await crearPerfil(su, e.a.empresa, e.a.centros.extra, { rol: "superadmin" })).id;
    superB = (await crearPerfil(su, e.b.empresa, e.b.raiz, { rol: "superadmin" })).id;
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  const ejecutar = <T extends pg.QueryResultRow>(quien: string | null, sql: string, params: unknown[] = []) =>
    comoUsuarioConfirmando(app, quien, async (c) => (await c.query<T>(sql, params)).rows);
  const solicitudDe = async (persona: string, parque: string, centro: string) =>
    (
      await ejecutar<{ id: string }>(persona, "SELECT app_solicitud_crear($1, $2, $3, $4, 'Cierre del evento', NULL) AS id", [
        parque,
        centro,
        lunes("18:00:00"),
        lunes("20:00:00"),
      ])
    )[0]?.id ?? "";
  const revisar = (quien: string, solicitud: string) =>
    ejecutar(quien, "SELECT app_solicitud_revisar($1, 'aprobada', NULL)", [solicitud]);
  const invitar = (quien: string, rol: string, centro = e.a.centros.norte, email = nuevoEmail(), hash = nuevoHash()) =>
    ejecutar<{ id: string }>(quien, "SELECT id FROM app_invitacion_crear($1, 'Iván', $2, $3, $4)", [email, rol, centro, hash]).then(
      ([fila]) => ({ id: fila?.id ?? "", email, hash }),
    );
  const alta = async (empresa: string) => {
    const { id: cuenta } = await crearCuenta(su, { email_verificado_en: new Date() });
    const { id } = await insertar(su, "registro_pendiente", {
      cuenta_id: cuenta,
      empresa_id: empresa,
      email: nuevoEmail(),
      nombre_completo: "Ana",
      puesto: "Jardinera",
    });
    return { id, cuenta };
  };
  /** Una fila de cada tabla en la empresa A. */
  async function llenarA(): Promise<void> {
    const { empNorte1, adminRaiz } = e.a.perfiles;
    const id = await abrirJornada(su, e, { entrada_en: lunes("08:40:00") });
    await cerrarJornada(su, id, lunes("17:00:00"));
    await ejecutar(adminRaiz, "SELECT app_jornada_ajustar($1, 'marcada', $2, NULL, 'Olvidó marcar')", [id, lunes("08:30:00")]);
    await ejecutar(
      adminRaiz,
      `SELECT app_horario_guardar($1, '[{"dia":1,"entrada":"08:00","salida":"17:00","toleranciaEntrada":0,"toleranciaSalida":0}]')`,
      [empNorte1],
    );
    await solicitudDe(empNorte1, e.a.parques.pqNorte1, e.a.centros.norte1);
    await invitar(adminRaiz, "empleado");
    await alta(e.a.empresa);
  }

  it("ve lo mismo que un admin de la raíz, sea cual sea su centro, y nada de otra empresa", async () => {
    await llenarA();
    for (const [tabla, consulta] of Object.entries(CONSULTAS)) {
      const deLaRaiz = await idsVisibles(app, e.a.perfiles.adminRaiz, consulta);
      expect(deLaRaiz.length, tabla).toBeGreaterThan(0);
      expect(await idsVisibles(app, superA, consulta), tabla).toEqual(deLaRaiz);
      const deB = await idsVisibles(app, superB, consulta);
      expect(deB.filter((id) => deLaRaiz.includes(id)), tabla).toEqual([]);
    }
    expect(await idsVisibles(app, superB, CONSULTAS.jornada)).toEqual([]);
  });

  it("RP-05: los avisos le llegan de todos los suyos, y de nadie más", async () => {
    const todos = [...Object.values(e.a.perfiles), superA, superB, e.b.adminB];
    const comprobar = async () => {
      for (const persona of todos) {
        const { rows } = await app.query<{ id: string }>("SELECT id FROM app_lectores_de_persona($1) AS id", [persona]);
        const ven = [];
        for (const lector of todos) {
          const visibles = await idsVisibles(app, lector, "SELECT id FROM app_personas_en_alcance() AS id");
          ven.push(...(visibles.includes(persona) ? [lector] : []));
        }
        expect(ordenar(rows.map((r) => r.id))).toEqual(ordenar(ven));
      }
    };
    await comprobar();
    const { rows } = await app.query<{ id: string }>("SELECT id FROM app_lectores_de_persona($1) AS id", [e.a.perfiles.empSur]);
    expect(ordenar(rows.map((r) => r.id))).toEqual(ordenar([e.a.perfiles.empSur, e.a.perfiles.adminRaiz, superA]));
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [superA]);
    await comprobar();

    const { cuenta } = await alta(e.b.empresa);
    const deAlta = await app.query<{ id: string }>("SELECT id FROM app_lectores_de_alta($1, $2) AS id", [cuenta, e.b.empresa]);
    expect(ordenar(deAlta.rows.map((r) => r.id))).toEqual(ordenar([cuenta, superB, e.b.adminB]));
  });

  it("gestiona a cualquiera de su empresa: horario, ajuste, horas extras y altas", async () => {
    const { empNorte1, adminRaiz } = e.a.perfiles;
    await ejecutar(superA, "SELECT app_horario_guardar($1, '[]')", [empNorte1]);
    const jornada = await abrirJornada(su, e);
    await cerrarJornada(su, jornada, lunes("17:00:00"));
    await ejecutar(superA, "SELECT app_jornada_ajustar($1, 'marcada', NULL, $2, 'Se quedó a cerrar')", [jornada, lunes("17:30:00")]);
    await revisar(superA, await solicitudDe(empNorte1, e.a.parques.pqNorte1, e.a.centros.norte1));
    await revisar(superA, await solicitudDe(adminRaiz, e.a.parques.pqSur, e.a.centros.sur));
    const { id, cuenta } = await alta(e.a.empresa);
    await ejecutar(superA, "SELECT app_alta_aprobar($1, $2, NULL)", [id, e.a.centros.norte1]);
    const { rows } = await su.query("SELECT rol, centro_costo_id FROM perfil WHERE id = $1", [cuenta]);
    expect(rows).toEqual([{ rol: "empleado", centro_costo_id: e.a.centros.norte1 }]);
    await ejecutar(superA, "SELECT app_alta_rechazar($1, 'No')", [(await alta(e.a.empresa)).id]);
  });

  it("RNF-02: no toca nada de otra empresa", async () => {
    const jornada = await abrirJornada(su, e);
    await cerrarJornada(su, jornada, lunes("17:00:00"));
    const solicitud = await solicitudDe(e.a.perfiles.empNorte1, e.a.parques.pqNorte1, e.a.centros.norte1);
    const deA = await alta(e.a.empresa);
    for (const [regla, accion] of [
      ["horario_persona_en_alcance", () => ejecutar(superB, "SELECT app_horario_guardar($1, '[]')", [e.a.perfiles.empNorte1])],
      [
        "ajuste_jornada_en_alcance",
        () => ejecutar(superB, "SELECT app_jornada_ajustar($1, 'marcada', NULL, $2, 'x')", [jornada, lunes("17:30:00")]),
      ],
      ["solicitud_existe", () => revisar(superB, solicitud)],
      ["alta_centro_en_alcance", () => ejecutar(superB, "SELECT app_alta_aprobar($1, $2, NULL)", [deA.id, e.a.centros.norte])],
      ["alta_pendiente", () => ejecutar(superB, "SELECT app_alta_aprobar($1, $2, NULL)", [deA.id, e.b.raiz])],
      ["invitacion_centro_en_alcance", () => invitar(superB, "superadmin", e.a.centros.norte)],
    ] as const) {
      await expect(accion(), regla).rejects.toMatchObject(viola(regla));
    }
  });

  it("RN-28: tampoco aprueba sus propias horas extras; otro super admin sí", async () => {
    const propia = await solicitudDe(superA, e.a.parques.pqNorte1, e.a.centros.extra);
    await expect(revisar(superA, propia)).rejects.toMatchObject(viola("solicitud_no_propia"));
    const otro = (await crearPerfil(su, e.a.empresa, e.a.centros.sur, { rol: "superadmin" })).id;
    await revisar(otro, propia);
  });

  it("RN-28: si lo intenta firmar el propio sistema por uno de otra empresa, no vale", async () => {
    const solicitud = await solicitudDe(e.a.perfiles.empNorte1, e.a.parques.pqNorte1, e.a.centros.norte1);
    await expect(
      su.query("UPDATE solicitud_horas_extras SET estado = 'aprobada', revisado_por = $2, revisado_en = now() WHERE id = $1", [
        solicitud,
        superB,
      ]),
    ).rejects.toMatchObject({ constraint: "solicitud_revisor_valido" });
  });

  it("RN-05: puede ser jefe de un centro, y un admin que asciende lo sigue siendo", async () => {
    const jefe = async () => (await su.query("SELECT jefe_id FROM centro_costo WHERE id = $1", [e.a.centros.norte])).rows[0]?.jefe_id;
    await su.query("UPDATE centro_costo SET jefe_id = $1 WHERE id = $2", [superA, e.a.centros.norte]);
    await su.query("UPDATE perfil SET rol = 'admin' WHERE id = $1", [superA]);
    await su.query("UPDATE perfil SET rol = 'superadmin' WHERE id = $1", [superA]);
    expect(await jefe()).toBe(superA);
    await su.query("UPDATE perfil SET rol = 'empleado' WHERE id = $1", [superA]);
    expect(await jefe()).toBeNull();
  });

  it("RP-03: al degradarlo a admin se queda al momento con su subárbol", async () => {
    await su.query("UPDATE perfil SET rol = 'admin' WHERE id = $1", [superA]);
    expect(await idsVisibles(app, superA, CONSULTA_IDS.perfil)).toEqual(ordenar([superA, e.a.perfiles.empExtra]));
    await expect(ejecutar(superA, "SELECT app_horario_guardar($1, '[]')", [e.a.perfiles.empNorte1])).rejects.toMatchObject(
      viola("horario_persona_en_alcance"),
    );
  });

  describe("Invitar a otro super admin (C3)", () => {
    const aceptar = (hash: Buffer) =>
      ejecutar<{ usuario_id: string }>(null, "SELECT usuario_id FROM app_invitacion_aceptar($1, $2)", [hash, HASH]);
    const consultar = (hash: Buffer) => comoUsuario(app, null, (c) => c.query("SELECT rol FROM app_invitacion_consultar($1)", [hash]));

    it("solo lo hace un super admin, en cualquier centro de su empresa", async () => {
      await expect(invitar(e.a.perfiles.adminRaiz, "superadmin")).rejects.toMatchObject(viola("invitacion_solo_superadmin"));
      const { hash } = await invitar(superA, "superadmin", e.a.centros.norte1);
      expect((await consultar(hash)).rows).toEqual([{ rol: "superadmin" }]);
      const [cuenta] = await aceptar(hash);
      const { rows } = await su.query("SELECT rol, empresa_id FROM perfil WHERE id = $1", [cuenta?.usuario_id]);
      expect(rows).toEqual([{ rol: "superadmin", empresa_id: e.a.empresa }]);
    });

    it.each([
      ["lo degradan a admin", "rol = 'admin', centro_costo_id = (SELECT id FROM centro_costo c WHERE c.empresa_id = perfil.empresa_id AND padre_id IS NULL)"],
      ["le dan de baja", "activo = false"],
    ])("si a quien invitó %s, la invitación deja de valer", async (_caso, cambio) => {
      const { hash } = await invitar(superA, "superadmin");
      await su.query(`UPDATE perfil SET ${cambio} WHERE id = $1`, [superA]);
      expect((await consultar(hash)).rows).toEqual([]);
      await expect(aceptar(hash)).rejects.toMatchObject(viola("invitacion_vigente"));
    });

    it.each([
      ["lo degradan", "rol = 'empleado'"],
      ["le dan de baja", "activo = false"],
    ])("si mientras la aceptan a quien invitó %s, no entra", async (_caso, cambio) => {
      const { hash, email } = await invitar(superA, "superadmin");
      await su.query("BEGIN");
      await su.query(`UPDATE perfil SET ${cambio} WHERE id = $1`, [superA]);
      const resultado = await dejarEsperando(app, otra, () => aceptar(hash));
      await su.query("COMMIT");
      expect(await resultado()).toMatchObject(viola("invitacion_vigente"));
      expect((await su.query("SELECT 1 FROM cuenta WHERE email = $1", [email])).rowCount).toBe(0);
    });

    it("al volver a invitarlo, el enlace anterior deja de valer", async () => {
      const { hash, email } = await invitar(superA, "superadmin");
      const nueva = await invitar(superA, "superadmin", e.a.centros.sur, email);
      expect((await consultar(hash)).rows).toEqual([]);
      expect((await consultar(nueva.hash)).rows).toHaveLength(1);
    });

    it("un admin, aunque sea de la raíz, no la ve, ni la anula, ni la reemplaza", async () => {
      const { adminRaiz } = e.a.perfiles;
      const { id, email, hash } = await invitar(superA, "superadmin");
      expect(await idsVisibles(app, adminRaiz, CONSULTAS.invitacion)).toEqual([]);
      expect(await idsVisibles(app, superA, CONSULTAS.invitacion)).toEqual([id]);
      expect(await ejecutar(adminRaiz, "SELECT app_invitacion_anular($1) AS hecho", [id])).toEqual([{ hecho: false }]);
      await invitar(adminRaiz, "empleado", e.a.centros.norte, email);
      expect((await consultar(hash)).rows).toHaveLength(1);
      expect(await ejecutar(superA, "SELECT app_invitacion_anular($1) AS hecho", [id])).toEqual([{ hecho: true }]);
    });
  });
});
