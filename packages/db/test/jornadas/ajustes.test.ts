import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, dejarEsperando, insertar } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";
import { abrirJornada, CENTRO, cerrarJornada, lunes, martes, SIN_HORARIO } from "./jornada-de-prueba.js";

const sinPermiso = { code: "42501" };
const viola = (constraint: string) => ({ code: "23514", constraint });
const ID_INEXISTENTE = "00000000-0000-0000-0000-000000000009";

interface Ajuste {
  quien?: string;
  entrada?: Date | null;
  salida?: Date | null;
  motivo?: string | null;
  version?: string | null;
}

describe("Ajuste de una jornada (C4, RN-18, RN-20)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  const jornada = async (id: string) =>
    (await su.query("SELECT * FROM jornada_cumplimiento WHERE id = $1", [id])).rows[0] as Record<string, unknown>;
  const version = async (id: string) => (await jornada(id)).version as string;
  const ajustar = async (id: string, cambios: Ajuste, conexion = app) => {
    const { quien = e.a.perfiles.adminNorte, entrada = null, salida = null, motivo = "Olvidó marcar" } = cambios;
    const vista = cambios.version === undefined ? await version(id) : cambios.version;
    return comoUsuarioConfirmando(conexion, quien, async (c) => {
      const { rows } = await c.query<{ id: string }>("SELECT app_jornada_ajustar($1, $2, $3, $4, $5) AS id", [
        id,
        vista,
        entrada,
        salida,
        motivo,
      ]);
      return rows[0]?.id as string;
    });
  };
  const cerrada = async (cambios: object = {}, salida = lunes("17:00:00"), precision: number | null = 10) => {
    const id = await abrirJornada(su, e, cambios);
    await cerrarJornada(su, id, salida, precision);
    return id;
  };
  const incidencias = async (id: string) =>
    ((await jornada(id)).incidencias as { tipo: string; minutos: number | null }[]).map(({ tipo, minutos }) => [tipo, minutos]);
  const historial = async (id: string, quien = e.a.perfiles.adminNorte) =>
    comoUsuario(app, quien, async (c) => (await c.query("SELECT * FROM app_jornada_ajustes($1)", [id])).rows);

  describe("Qué cambia", () => {
    it("RN-20: cambia las horas y guarda las anteriores, las nuevas, el motivo, quién y cuándo", async () => {
      const id = await cerrada({ entrada_en: lunes("08:40:00") });
      const ajuste = await ajustar(id, { entrada: lunes("08:00:00"), salida: lunes("17:30:00"), motivo: "El GPS no cargaba" });
      expect(await jornada(id)).toMatchObject({ entrada_en: lunes("08:00:00"), salida_en: lunes("17:30:00"), ajuste_id: ajuste });
      expect(await historial(id)).toEqual([
        {
          id: ajuste,
          motivo: "El GPS no cargaba",
          autor: "Persona de prueba",
          creado_en: expect.any(Date),
          entrada_en_anterior: lunes("08:40:00"),
          salida_en_anterior: lunes("17:00:00"),
          entrada_en_nueva: lunes("08:00:00"),
          salida_en_nueva: lunes("17:30:00"),
          incidencias_anteriores: [{ tipo: "llegada_tarde", minutos: 40, detalle: null }],
        },
      ]);
    });

    it.each([
      ["salida_en", { entrada: lunes("07:55:00") }],
      ["entrada_en", { salida: lunes("17:30:00") }],
    ])("lo que no se indica se queda exactamente como estaba: %s", async (columna, cambio) => {
      const id = await cerrada();
      await su.query(`UPDATE jornada SET ${columna} = ${columna} + interval '12.345678 seconds' WHERE id = $1`, [id]);
      await ajustar(id, cambio);
      const { rows } = await su.query(`SELECT to_char(${columna}, 'SS.US') AS s FROM jornada WHERE id = $1`, [id]);
      expect(rows).toEqual([{ s: "12.345678" }]);
    });

    it("RN-20: no vuelve a validar la geocerca ni toca los marcajes", async () => {
      const id = await cerrada({ entrada_dentro_geocerca: false });
      const resto = async () =>
        (await su.query("SELECT to_jsonb(j) - '{salida_en,ajuste_id,actualizado_en,actualizado_por}'::text[] AS r FROM jornada j WHERE id = $1", [id])).rows;
      const antes = await resto();
      await ajustar(id, { salida: lunes("18:00:00") });
      expect(await resto()).toEqual(antes);
      const { rows } = await su.query("SELECT actualizado_por FROM jornada WHERE id = $1", [id]);
      expect(rows).toEqual([{ actualizado_por: e.a.perfiles.adminNorte }]);
    });

    it("cierra la jornada que alguien de baja dejó abierta, sin coordenadas", async () => {
      const { empNorte1 } = e.a.perfiles;
      const id = await abrirJornada(su, e, { entrada_en: lunes("08:30:00") });
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [empNorte1]);
      await ajustar(id, { salida: lunes("12:00:00"), motivo: "Baja sin marcar la salida" });
      expect(await jornada(id)).toMatchObject({ salida_en: lunes("12:00:00"), salida_dentro_geocerca: null, minutos_extra: 0 });
      expect(await incidencias(id)).toEqual([["llegada_tarde", 30], ["salida_temprana", 300]]);
    });

    it("puede corregir solo la entrada de una jornada en curso, y la persona la cierra después", async () => {
      const { empNorte1 } = e.a.perfiles;
      const id = await abrirJornada(su, e, { entrada_en: lunes("08:40:00"), ...SIN_HORARIO, parque_distinto: true });
      await ajustar(id, { entrada: lunes("08:00:00") });
      expect(await jornada(id)).toMatchObject({ entrada_en: lunes("08:00:00"), salida_en: null, incidencias: [] });
      await comoUsuarioConfirmando(app, empNorte1, (c) => c.query("SELECT app_jornada_salir($1, $2, 5)", [CENTRO.lat, CENTRO.lon]));
      expect(await incidencias(id)).toEqual([["parque_distinto", null]]);
    });

    it("un admin puede ajustar la suya, y queda a su nombre", async () => {
      const { adminNorte } = e.a.perfiles;
      const id = await cerrada({ empleado_id: adminNorte });
      await ajustar(id, { salida: lunes("17:10:00") });
      const { rows } = await su.query("SELECT empleado_id, ajustado_por FROM ajuste_jornada WHERE jornada_id = $1", [id]);
      expect(rows).toEqual([{ empleado_id: adminNorte, ajustado_por: adminNorte }]);
    });
  });

  describe("RN-18: las incidencias se vuelven a calcular", () => {
    it("solo se ven las de la versión corregida; las anteriores quedan en el historial", async () => {
      const id = await cerrada({ entrada_en: lunes("08:40:00") });
      expect(await incidencias(id)).toEqual([["llegada_tarde", 40]]);
      await ajustar(id, { entrada: lunes("08:00:00") });
      expect(await incidencias(id)).toEqual([]);
      await ajustar(id, { salida: lunes("16:00:00") });
      expect(await incidencias(id)).toEqual([["salida_temprana", 60]]);
      await ajustar(id, { salida: lunes("17:00:00") });
      expect(await incidencias(id)).toEqual([]);
      const anteriores = (await historial(id)).map(({ incidencias_anteriores }) =>
        incidencias_anteriores.map(({ tipo }: { tipo: string }) => tipo),
      );
      // Del más reciente al más antiguo.
      expect(anteriores).toEqual([["salida_temprana"], [], ["llegada_tarde"]]);
    });

    it("el parque distinto y el GPS impreciso son del marcaje: se conservan tal como se midieron", async () => {
      const id = await cerrada({ parque_distinto: true, entrada_precision_metros: 300 });
      const antes = await jornada(id);
      await su.query("UPDATE empresa SET gps_precision_maxima_metros = 1000 WHERE id = $1", [e.a.empresa]);
      await ajustar(id, { salida: lunes("17:05:00") });
      await ajustar(id, { salida: lunes("17:06:00") });
      expect((await jornada(id)).incidencias).toEqual(antes.incidencias);
      expect(antes.incidencias).toHaveLength(2);
    });

    it("bajar el umbral del GPS no señala después lo que al marcar era preciso", async () => {
      const id = await cerrada({ entrada_precision_metros: 50 });
      await su.query("UPDATE empresa SET gps_precision_maxima_metros = 10 WHERE id = $1", [e.a.empresa]);
      await ajustar(id, { salida: lunes("17:05:00") });
      expect(await incidencias(id)).toEqual([]);
    });

    it("RN-31: los minutos extra siguen a la salida corregida", async () => {
      const id = await cerrada();
      await ajustar(id, { salida: lunes("18:15:00") });
      expect(await jornada(id)).toMatchObject({ minutos_extra: 75 });
    });
  });

  describe("RN-19: horario de la jornada corregida", () => {
    const darHorario = (dia: number, entrada: string, salida: string) =>
      insertar(
        su,
        "horario",
        { empresa_id: e.a.empresa, empleado_id: e.a.perfiles.empNorte1, dia_semana: dia, hora_entrada: entrada, hora_salida: salida },
        "empleado_id",
      );

    it("el mismo día conserva el que tenía al entrar, aunque el horario haya cambiado", async () => {
      const id = await cerrada();
      await darHorario(1, "06:00", "14:00");
      await ajustar(id, { entrada: lunes("08:20:00") });
      expect(await jornada(id)).toMatchObject({ entrada_programada_en: lunes("08:00:00") });
      expect(await incidencias(id)).toEqual([["llegada_tarde", 20]]);
    });

    it("si la entrada pasa a otro día local, toma el de ese día", async () => {
      await darHorario(1, "22:00", "06:00");
      const id = await cerrada({ entrada_en: martes("00:20:00"), ...SIN_HORARIO }, martes("06:00:00"));
      expect(await incidencias(id)).toEqual([]);
      await ajustar(id, { entrada: lunes("22:15:00") });
      expect(await jornada(id)).toMatchObject({
        entrada_programada_en: lunes("22:00:00"),
        salida_programada_en: martes("06:00:00"),
        tolerancia_entrada_min: 10,
      });
      expect(await incidencias(id)).toEqual([["llegada_tarde", 15]]);
      await ajustar(id, { entrada: martes("00:20:00") });
      expect(await jornada(id)).toMatchObject({ entrada_programada_en: null, tolerancia_salida_min: null });
    });
  });

  describe("RN-19: si un ajuste la llevó a otro día y otro la devuelve", () => {
    const horarioDelLunes = () =>
      insertar(
        su,
        "horario",
        { empresa_id: e.a.empresa, empleado_id: e.a.perfiles.empNorte1, dia_semana: 1, hora_entrada: "06:00", hora_salida: "14:00" },
        "empleado_id",
      );
    it.each([
      ["recupera el horario que guardó al entrar", {}, lunes("08:00:00"), 10, [["llegada_tarde", 20]]],
      ["sigue sin horario si al entrar no tenía", SIN_HORARIO, null, null, []],
    ])("%s", async (_caso, guardado, programada, tolerancia, esperadas) => {
      const id = await cerrada({ entrada_en: lunes("08:20:00"), ...guardado }, martes("17:00:00"));
      await horarioDelLunes();
      await ajustar(id, { entrada: martes("08:20:00") });
      await ajustar(id, { entrada: martes("08:30:00") });
      expect(await jornada(id)).toMatchObject({ entrada_programada_en: null });
      await ajustar(id, { entrada: lunes("08:20:00") });
      expect(await jornada(id)).toMatchObject({ entrada_programada_en: programada, tolerancia_entrada_min: tolerancia });
      expect(await incidencias(id)).toEqual(esperadas);
    });
  });

  describe("RN-19 / C7: si la empresa cambió de zona horaria después de marcar", () => {
    const aBogota = () => su.query("UPDATE empresa SET zona_horaria = 'America/Bogota' WHERE id = $1", [e.a.empresa]);
    // Turno del lunes a las 23:00. Entró a las 23:05, que en Bogotá (UTC-5) ya es martes.
    const NOCTURNA = {
      entrada_en: lunes("23:05:00"),
      entrada_programada_en: lunes("23:00:00"),
      salida_programada_en: martes("07:00:00"),
    };
    const DE_ENTONCES = { entrada_programada_en: lunes("23:00:00"), salida_programada_en: martes("07:00:00") };

    it("corregir unos minutos no la saca del día en que se marcó: conserva su horario", async () => {
      const id = await cerrada(NOCTURNA, martes("06:50:00"));
      await aBogota();
      // Un ajuste ya hecho en la zona nueva tampoco cambia la de entonces.
      await ajustar(id, { salida: martes("07:00:00") });
      await ajustar(id, { entrada: lunes("22:55:00") });
      expect(await jornada(id)).toMatchObject(DE_ENTONCES);
      expect(await incidencias(id)).toEqual([]);
    });

    it("si la habían llevado a otro día, al devolverla recupera el de entonces", async () => {
      const id = await cerrada(NOCTURNA, martes("12:00:00"));
      await ajustar(id, { entrada: martes("08:00:00") });
      expect(await jornada(id)).toMatchObject({ entrada_programada_en: null });
      await aBogota();
      await ajustar(id, { entrada: lunes("22:55:00") });
      expect(await jornada(id)).toMatchObject(DE_ENTONCES);
    });

    it("en un día distinto vale el horario vigente, en la zona vigente", async () => {
      const id = await cerrada({}, martes("16:00:00"));
      await insertar(
        su,
        "horario",
        { empresa_id: e.a.empresa, empleado_id: e.a.perfiles.empNorte1, dia_semana: 2, hora_entrada: "08:00", hora_salida: "17:00" },
        "empleado_id",
      );
      await aBogota();
      await ajustar(id, { entrada: martes("07:30:00") });
      expect(await jornada(id)).toMatchObject({ entrada_programada_en: martes("07:00:00"), salida_programada_en: martes("16:00:00") });
      expect(await incidencias(id)).toEqual([["llegada_tarde", 30]]);
    });
  });

  describe("Qué se rechaza", () => {
    it.each([
      ["sin motivo", { motivo: null }, { code: "23502" }],
      ["con un motivo en blanco", { motivo: " \n " }, viola("ajuste_motivo")],
      ["con un motivo enorme", { motivo: "a".repeat(501) }, viola("ajuste_motivo")],
      ["sin cambiar nada", { salida: null }, viola("ajuste_cambia_algo")],
      ["con las mismas horas", { salida: lunes("17:00:00") }, viola("ajuste_cambia_algo")],
      ["con la salida antes de la entrada", { salida: lunes("07:00:00") }, viola("ajuste_rango")],
      ["con la salida igual a la entrada", { entrada: lunes("17:30:00") }, viola("ajuste_rango")],
      ["con una hora futura", { salida: new Date(Date.now() + 60_000) }, viola("ajuste_futuro")],
    ])("%s", async (_caso, cambios, error) => {
      const id = await cerrada();
      await expect(ajustar(id, { salida: lunes("17:30:00"), ...cambios })).rejects.toMatchObject(error);
      expect(await jornada(id)).toMatchObject({ entrada_en: lunes("08:00:00"), salida_en: lunes("17:00:00"), ajuste_id: null });
    });

    it("RN-15: no puede cruzarse con otra jornada de la persona; tocarse, sí", async () => {
      const primera = await cerrada({}, lunes("12:00:00"));
      const segunda = await cerrada({ entrada_en: lunes("13:00:00") });
      await cerrada({ entrada_en: lunes("09:00:00"), empleado_id: e.a.perfiles.empNorte });
      await expect(ajustar(primera, { salida: lunes("13:00:01") })).rejects.toMatchObject(viola("ajuste_solapado"));
      await expect(ajustar(segunda, { entrada: lunes("11:59:59") })).rejects.toMatchObject(viola("ajuste_solapado"));
      await ajustar(primera, { salida: lunes("13:00:00") });
      await ajustar(primera, { salida: lunes("12:30:00") });
      await ajustar(segunda, { entrada: lunes("12:30:00") });
      const abierta = await abrirJornada(su, e, { entrada_en: lunes("18:00:00") });
      await expect(ajustar(segunda, { salida: lunes("19:00:00") })).rejects.toMatchObject(viola("ajuste_solapado"));
      await expect(ajustar(abierta, { entrada: lunes("16:00:00") })).rejects.toMatchObject(viola("ajuste_solapado"));
    });

    it("si la jornada cambió desde que se miró, no pisa el cambio", async () => {
      const id = await abrirJornada(su, e);
      const vistaAbierta = await version(id);
      await cerrarJornada(su, id, lunes("17:00:00"));
      await expect(ajustar(id, { entrada: lunes("08:05:00"), version: vistaAbierta })).rejects.toMatchObject(viola("ajuste_version"));
      const vista = await version(id);
      await ajustar(id, { entrada: lunes("08:05:00"), version: vista });
      for (const vieja of [vista, null]) {
        await expect(ajustar(id, { salida: lunes("17:30:00"), version: vieja })).rejects.toMatchObject(viola("ajuste_version"));
      }
    });

    it("dos admins a la vez: uno gana y al otro se le avisa", async () => {
      const { adminRaiz } = e.a.perfiles;
      const id = await cerrada();
      const vista = await version(id);
      const resultados = await Promise.allSettled([
        ajustar(id, { entrada: lunes("08:05:00"), version: vista }),
        ajustar(id, { salida: lunes("17:30:00"), version: vista, quien: adminRaiz }, otra),
      ]);
      expect(resultados.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(resultados.find(({ status }) => status === "rejected")).toMatchObject({ reason: viola("ajuste_version") });
      expect(await historial(id)).toHaveLength(1);
    });
  });

  describe("Quién puede", () => {
    it("RP-01: solo un admin con la persona en su subárbol", async () => {
      const { adminNorte, empNorte1, empNorte, empSur } = e.a.perfiles;
      const suya = await cerrada();
      const ajena = await cerrada({ empleado_id: empSur });
      for (const quien of [empNorte1, empNorte]) {
        await expect(ajustar(suya, { quien, salida: lunes("17:30:00") })).rejects.toMatchObject(viola("ajuste_solo_admin"));
      }
      for (const [quien, id] of [[adminNorte, ajena], [e.b.adminB, suya], [adminNorte, ID_INEXISTENTE]] as const) {
        await expect(ajustar(id, { quien, salida: lunes("17:30:00"), version: "x" })).rejects.toMatchObject(
          viola("ajuste_jornada_en_alcance"),
        );
      }
    });

    it.each([
      ["degradan al admin", "adminNorte", "rol = 'empleado'", "ajuste_solo_admin"],
      ["dan de baja al admin", "adminNorte", "activo = false", "ajuste_solo_admin"],
      ["trasladan a la persona", "empNorte1", "centro_costo_id = (SELECT id FROM centro_costo c WHERE c.empresa_id = perfil.empresa_id AND padre_id IS NULL)", "ajuste_jornada_en_alcance"],
    ] as const)("RP-02 / RP-03: si mientras guarda %s, no entra", async (_caso, quien, cambio, regla) => {
      const id = await cerrada();
      const vista = await version(id);
      await su.query("BEGIN");
      await su.query(`UPDATE perfil SET ${cambio} WHERE id = $1`, [e.a.perfiles[quien]]);
      const resultado = await dejarEsperando(app, otra, () => ajustar(id, { salida: lunes("17:30:00"), version: vista }));
      await su.query("COMMIT");
      expect(await resultado()).toMatchObject(viola(regla));
    });

    it("RP-01: el historial lo ven la propia persona y sus admins, con el nombre de quien ajustó", async () => {
      const { adminRaiz, adminNorte, empNorte, empNorte1, empSur } = e.a.perfiles;
      await su.query("UPDATE perfil SET nombre_completo = 'Marta Jefa' WHERE id = $1", [adminRaiz]);
      const id = await cerrada();
      await ajustar(id, { quien: adminRaiz, salida: lunes("17:30:00") });
      for (const lector of [empNorte1, adminNorte, adminRaiz]) {
        expect(await historial(id, lector)).toMatchObject([{ autor: "Marta Jefa" }]);
      }
      for (const ajeno of [empNorte, empSur, e.b.adminB]) {
        expect(await historial(id, ajeno)).toEqual([]);
        const { rows } = await comoUsuario(app, ajeno, (c) => c.query("SELECT id FROM ajuste_jornada"));
        expect(rows).toEqual([]);
      }
    });

    it("RNF-09 / RN-21: nadie cambia ni borra un ajuste, y la app solo los crea con la función", async () => {
      const id = await cerrada();
      await ajustar(id, { salida: lunes("17:30:00") });
      for (const sql of ["UPDATE ajuste_jornada SET motivo = 'x' WHERE jornada_id = $1", "DELETE FROM ajuste_jornada WHERE jornada_id = $1"]) {
        await expect(su.query(sql, [id])).rejects.toMatchObject(viola("ajuste_inmutable"));
        await expect(comoUsuario(app, e.a.perfiles.adminRaiz, (c) => c.query(sql, [id]))).rejects.toMatchObject(sinPermiso);
      }
      await expect(
        comoUsuario(app, e.a.perfiles.adminRaiz, (c) => c.query("UPDATE jornada SET salida_en = now() WHERE id = $1", [id])),
      ).rejects.toMatchObject(sinPermiso);
      await expect(
        comoUsuario(app, e.a.perfiles.adminRaiz, (c) => c.query("INSERT INTO ajuste_jornada (motivo) VALUES ('x')")),
      ).rejects.toMatchObject(sinPermiso);
    });

    it("RN-01 / RN-20: el historial tampoco admite del sistema un ajuste incoherente", async () => {
      const id = await cerrada();
      await ajustar(id, { salida: lunes("17:30:00") });
      const insertarAjuste = (cambios: object) =>
        insertar(su, "ajuste_jornada", {
          empresa_id: e.a.empresa,
          jornada_id: id,
          empleado_id: e.a.perfiles.empNorte1,
          ajustado_por: e.a.perfiles.adminNorte,
          motivo: "Prueba",
          entrada_en_anterior: lunes("08:00:00"),
          salida_en_anterior: lunes("17:30:00"),
          entrada_en_nueva: lunes("08:00:00"),
          salida_en_nueva: lunes("18:00:00"),
          anterior_id: ID_INEXISTENTE,
          ...cambios,
        });
      await expect(insertarAjuste({ salida_en_nueva: null })).rejects.toMatchObject(viola("ajuste_no_reabre"));
      await expect(insertarAjuste({ ajustado_por: e.b.adminB, anterior_id: null })).rejects.toMatchObject({ code: "23505" });
      await expect(insertarAjuste({})).rejects.toMatchObject({ code: "23503" });
      const { rows } = await su.query<{ id: string }>("SELECT id FROM ajuste_jornada WHERE jornada_id = $1", [id]);
      await expect(insertarAjuste({ ajustado_por: e.b.adminB, anterior_id: rows[0]?.id })).rejects.toMatchObject({ code: "23503" });
      const otraJornada = await cerrada({ empleado_id: e.a.perfiles.empNorte });
      await expect(su.query("UPDATE jornada SET ajuste_id = $2 WHERE id = $1", [otraJornada, rows[0]?.id])).rejects.toMatchObject({
        code: "23503",
      });
    });

    it("RN-09: no se borra a quien ha ajustado una jornada", async () => {
      const { adminRaiz } = e.a.perfiles;
      await ajustar(await cerrada(), { quien: adminRaiz, salida: lunes("17:30:00") });
      await expect(su.query("DELETE FROM perfil WHERE id = $1", [adminRaiz])).rejects.toMatchObject({
        code: "23503",
        table: "ajuste_jornada",
      });
    });

    it("RNF-14: avisa a quien ve la jornada", async () => {
      const id = await cerrada();
      const avisos: { tema: string; persona: string }[] = [];
      otra.on("notification", ({ payload }) => {
        const aviso = JSON.parse(payload ?? "null") as { tema: string; persona: string; empresa: string };
        if (aviso.empresa === e.a.empresa) {
          avisos.push(aviso);
        }
      });
      await otra.query("LISTEN carrousel_cambios");
      await ajustar(id, { salida: lunes("17:30:00") });
      await otra.query("SELECT 1");
      await new Promise((seguir) => setImmediate(seguir));
      await otra.query("UNLISTEN *");
      expect(avisos).toMatchObject([{ tema: "jornadas", persona: e.a.perfiles.empNorte1 }]);
    });
  });
});
