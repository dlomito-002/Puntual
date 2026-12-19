import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, insertar } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const sinPermiso = { code: "42501" };
const viola = (constraint: string) => ({ code: "23514", constraint });
const CENTRO = { lat: 14.6349, lon: -90.5069 };
/** Guatemala: UTC-6 todo el año. El 14 de diciembre de 2026 es lunes. */
const lunes = (hora: string) => new Date(`2026-12-14T${hora}-06:00`);
const martes = (hora: string) => new Date(`2026-12-15T${hora}-06:00`);

describe("Incidencias y cumplimiento (C4, RN-18, RN-19, RN-31)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let e: Escenario;

  beforeAll(async () => {
    [su, app] = await Promise.all([conectar(), conectarComoApp()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end()]);
  });

  const darHorario = (dia: number, entrada: string, salida: string, cambios: object = {}) =>
    insertar(
      su,
      "horario",
      { empresa_id: e.a.empresa, empleado_id: e.a.perfiles.empNorte1, dia_semana: dia, hora_entrada: entrada, hora_salida: salida, ...cambios },
      "empleado_id",
    );

  describe("RN-19: turno que corresponde a una entrada", () => {
    const turnoDe = async (instante: Date, persona = e.a.perfiles.empNorte1) =>
      (await su.query("SELECT * FROM jornada_turno_programado($1, $2)", [persona, instante])).rows;
    const turno = (entrada: Date, salida: Date) => [
      { entrada_en: entrada, salida_en: salida, tolerancia_entrada_min: 10, tolerancia_salida_min: 10 },
    ];

    it("es el del día local de la entrada, aunque en UTC ya sea otro día", async () => {
      await darHorario(1, "08:00", "17:00");
      expect(await turnoDe(lunes("08:20:00"))).toEqual(turno(lunes("08:00:00"), lunes("17:00:00")));
      expect(await turnoDe(lunes("23:59:00"))).toEqual(turno(lunes("08:00:00"), lunes("17:00:00")));
      expect(await turnoDe(martes("00:00:00"))).toEqual([]);
    });

    it("un turno nocturno termina al día siguiente", async () => {
      await darHorario(1, "22:00", "06:00");
      expect(await turnoDe(lunes("21:50:00"))).toEqual(turno(lunes("22:00:00"), martes("06:00:00")));
    });

    it("no cuenta un día inactivo ni el horario de otra persona", async () => {
      await darHorario(1, "08:00", "17:00", { activo: false });
      expect(await turnoDe(lunes("08:00:00"))).toEqual([]);
      expect(await turnoDe(lunes("08:00:00"), e.a.perfiles.empSur)).toEqual([]);
    });

    it("RNF-15: respeta el cambio de hora de verano", async () => {
      await su.query("UPDATE empresa SET zona_horaria = 'Europe/Madrid' WHERE id = $1", [e.a.empresa]);
      await darHorario(6, "22:00", "06:00");
      // La noche del sábado 28 al domingo 29 de marzo de 2026 dura una hora menos.
      expect(await turnoDe(new Date("2026-03-28T21:00:00Z"))).toEqual(
        turno(new Date("2026-03-28T21:00:00Z"), new Date("2026-03-29T04:00:00Z")),
      );
    });
  });

  describe("Al entrar", () => {
    const entrar = (quien: string, parque: string) =>
      comoUsuarioConfirmando(app, quien, async (c) => {
        const { rows } = await c.query<{ id: string }>("SELECT app_jornada_entrar($1, $2, $3, 5) AS id", [parque, CENTRO.lat, CENTRO.lon]);
        return rows[0]?.id as string;
      });
    const jornada = async (id: string) =>
      (await su.query<Record<string, unknown>>("SELECT * FROM jornada WHERE id = $1", [id])).rows[0] ?? {};

    it("la jornada guarda el horario de ese momento: cambiarlo después no la altera", async () => {
      const { adminNorte, empNorte1 } = e.a.perfiles;
      const dias = [1, 2, 3, 4, 5, 6, 7];
      for (const dia of dias) {
        await darHorario(dia, "08:00", "17:00", { tolerancia_entrada_min: 5 });
      }
      const id = await entrar(empNorte1, e.a.parques.pqNorte1);
      const { rows } = await su.query("SELECT * FROM jornada_turno_programado($1, (SELECT entrada_en FROM jornada WHERE id = $2))", [empNorte1, id]);
      const esperado = {
        entrada_programada_en: rows[0].entrada_en,
        salida_programada_en: rows[0].salida_en,
        tolerancia_entrada_min: 5,
        tolerancia_salida_min: 10,
      };
      expect(esperado.entrada_programada_en).toBeInstanceOf(Date);
      expect(await jornada(id)).toMatchObject(esperado);
      await comoUsuarioConfirmando(app, adminNorte, (c) => c.query("SELECT app_horario_guardar($1, '[]')", [empNorte1]));
      await su.query("UPDATE empresa SET zona_horaria = 'Asia/Tokyo' WHERE id = $1", [e.a.empresa]);
      expect(await jornada(id)).toMatchObject(esperado);
    });

    it("sin horario ese día, la jornada se abre igual", async () => {
      expect(await jornada(await entrar(e.a.perfiles.empNorte1, e.a.parques.pqNorte1))).toMatchObject({
        entrada_programada_en: null,
        salida_programada_en: null,
        tolerancia_entrada_min: null,
        parque_distinto: false,
      });
    });

    it("señala si el parque es de otro centro de costo, aunque el suyo esté habilitado", async () => {
      const id = await entrar(e.a.perfiles.empExtra, e.a.parques.pqNorte1);
      await su.query("UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [e.a.perfiles.empExtra, e.a.centros.norte1]);
      expect(await jornada(id)).toMatchObject({ parque_distinto: true });
    });
  });

  const PROGRAMADA = {
    entrada_programada_en: lunes("08:00:00"),
    salida_programada_en: lunes("17:00:00"),
    tolerancia_entrada_min: 10,
    tolerancia_salida_min: 10,
  };
  const abrir = async (cambios: object = {}) =>
    (
      await insertar(su, "jornada", {
        empresa_id: e.a.empresa,
        empleado_id: e.a.perfiles.empNorte1,
        parque_id: e.a.parques.pqNorte1,
        entrada_en: lunes("08:00:00"),
        entrada_lat: CENTRO.lat,
        entrada_lon: CENTRO.lon,
        entrada_precision_metros: 10,
        entrada_dentro_geocerca: true,
        entrada_parque_lat: CENTRO.lat,
        entrada_parque_lon: CENTRO.lon,
        entrada_parque_radio_metros: 100,
        ...PROGRAMADA,
        ...cambios,
      })
    ).id;
  const cerrar = (id: string, salida: Date, precision: number | null = 10, dentro = true) =>
    precision === null
      ? su.query("UPDATE jornada SET salida_en = $2 WHERE id = $1", [id, salida])
      : su.query(
          `UPDATE jornada SET salida_en = $2, salida_lat = $3, salida_lon = $4, salida_precision_metros = $5,
                  salida_dentro_geocerca = $6 WHERE id = $1`,
          [id, salida, CENTRO.lat, CENTRO.lon, precision, dentro],
        );
  const incidencias = async (id: string) =>
    (await su.query("SELECT tipo, minutos, detalle FROM incidencia WHERE jornada_id = $1 ORDER BY tipo", [id])).rows;

  describe("RN-18: al cerrar la jornada", () => {
    it("puntual y en su parque no genera ninguna; abierta, tampoco", async () => {
      const id = await abrir({ entrada_en: lunes("08:30:00") });
      expect(await incidencias(id)).toEqual([]);
      const otra = await abrir({ empleado_id: e.a.perfiles.empNorte });
      await cerrar(otra, lunes("17:00:00"));
      expect(await incidencias(otra)).toEqual([]);
    });

    it.each([
      ["justo en la tolerancia", "08:10:00", []],
      ["un segundo después", "08:10:01", [{ tipo: "llegada_tarde", minutos: 10, detalle: null }]],
      ["25 minutos y pico", "08:25:59", [{ tipo: "llegada_tarde", minutos: 25, detalle: null }]],
      ["antes de su hora", "07:00:00", []],
    ])("llegada tarde: %s", async (_caso, hora, esperadas) => {
      const id = await abrir({ entrada_en: lunes(hora) });
      await cerrar(id, lunes("17:00:00"));
      expect(await incidencias(id)).toEqual(esperadas);
    });

    it.each([
      ["justo en la tolerancia", "16:50:00", []],
      ["un segundo antes", "16:49:59", [{ tipo: "salida_temprana", minutos: 10, detalle: null }]],
      ["una hora antes", "16:00:00", [{ tipo: "salida_temprana", minutos: 60, detalle: null }]],
    ])("salida temprana: %s", async (_caso, hora, esperadas) => {
      const id = await abrir();
      await cerrar(id, lunes(hora));
      expect(await incidencias(id)).toEqual(esperadas);
    });

    it("sin horario ese día no hay llegada tarde ni salida temprana", async () => {
      const id = await abrir({
        entrada_programada_en: null,
        salida_programada_en: null,
        tolerancia_entrada_min: null,
        tolerancia_salida_min: null,
      });
      await cerrar(id, lunes("09:00:00"));
      expect(await incidencias(id)).toEqual([]);
    });

    it("parque distinto", async () => {
      const id = await abrir({ parque_distinto: true });
      await cerrar(id, lunes("17:00:00"));
      expect(await incidencias(id)).toEqual([{ tipo: "parque_distinto", minutos: null, detalle: null }]);
    });

    it.each([
      [100, 100, null],
      [100.2, 5, "entrada 101 m, máximo 100 m"],
      [5, 250, "salida 250 m, máximo 100 m"],
      [300, 250, "entrada 300 m, salida 250 m, máximo 100 m"],
    ])("GPS impreciso: entrada %d m y salida %d m", async (entrada, salida, detalle) => {
      const id = await abrir({ entrada_precision_metros: entrada });
      await cerrar(id, lunes("17:00:00"), salida);
      expect(await incidencias(id)).toEqual(detalle ? [{ tipo: "gps_impreciso", minutos: null, detalle }] : []);
    });

    it("el umbral de precisión es el de la empresa", async () => {
      await su.query("UPDATE empresa SET gps_precision_maxima_metros = 20 WHERE id = $1", [e.a.empresa]);
      const id = await abrir();
      await cerrar(id, lunes("17:00:00"), 21);
      expect(await incidencias(id)).toMatchObject([{ tipo: "gps_impreciso" }]);
    });

    it("se calculan igual si se cierra sin coordenadas, y pueden coincidir varias", async () => {
      const id = await abrir({ entrada_en: lunes("09:00:00"), parque_distinto: true, entrada_precision_metros: 500 });
      await cerrar(id, lunes("12:00:00"), null);
      expect((await incidencias(id)).map(({ tipo, minutos }) => [tipo, minutos])).toEqual([
        ["gps_impreciso", null],
        ["llegada_tarde", 60],
        ["parque_distinto", null],
        ["salida_temprana", 300],
      ]);
      const { rows } = await su.query("SELECT incidencias FROM jornada_cumplimiento WHERE id = $1", [id]);
      expect(rows[0].incidencias).toEqual([
        { tipo: "llegada_tarde", minutos: 60, detalle: null },
        { tipo: "salida_temprana", minutos: 300, detalle: null },
        { tipo: "parque_distinto", minutos: null, detalle: null },
        { tipo: "gps_impreciso", minutos: null, detalle: "entrada 500 m, máximo 100 m" },
      ]);
    });

    it("también al marcar la salida desde la app", async () => {
      const { empNorte1 } = e.a.perfiles;
      const id = await abrir({ parque_distinto: true });
      await comoUsuarioConfirmando(app, empNorte1, (c) => c.query("SELECT app_jornada_salir($1, $2, 5)", [CENTRO.lat, CENTRO.lon]));
      expect(await incidencias(id)).toEqual([{ tipo: "parque_distinto", minutos: null, detalle: null }]);
    });

    it("otro cambio en una jornada cerrada no las repite", async () => {
      const id = await abrir({ parque_distinto: true });
      await cerrar(id, lunes("17:00:00"));
      await cerrar(id, lunes("17:00:01"));
      expect(await incidencias(id)).toHaveLength(1);
    });
  });

  describe("Quién las ve y quién las toca", () => {
    const conIncidencia = async (empleado: string) => {
      const id = await abrir({ empleado_id: empleado, parque_distinto: true });
      await cerrar(id, lunes("17:00:00"));
      return id;
    };
    const visibles = (quien: string | null, tabla: string, columna: string) =>
      comoUsuario(app, quien, async (c) =>
        (await c.query<{ id: string }>(`SELECT ${columna} AS id FROM ${tabla}`)).rows.map(({ id }) => id).sort(),
      );

    it.each([
      ["incidencia", "empleado_id"],
      ["jornada_cumplimiento", "empleado_id"],
    ])("RP-01 / RNF-05: en %s cada persona ve lo suyo y un admin lo de su subárbol", async (tabla, columna) => {
      const { adminRaiz, adminNorte, empNorte, empNorte1, empSur } = e.a.perfiles;
      await conIncidencia(empNorte1);
      await conIncidencia(empSur);
      expect(await visibles(empNorte1, tabla, columna)).toEqual([empNorte1]);
      expect(await visibles(adminNorte, tabla, columna)).toEqual([empNorte1]);
      expect(await visibles(adminRaiz, tabla, columna)).toEqual([empNorte1, empSur].sort());
      for (const ajena of [empNorte, e.b.adminB, null]) {
        expect(await visibles(ajena, tabla, columna)).toEqual([]);
      }
    });

    it("RNF-09: nadie las cambia ni las borra, tampoco el sistema", async () => {
      const id = await conIncidencia(e.a.perfiles.empNorte1);
      for (const sql of ["UPDATE incidencia SET minutos = 1 WHERE jornada_id = $1", "DELETE FROM incidencia WHERE jornada_id = $1"]) {
        await expect(su.query(sql, [id])).rejects.toMatchObject(viola("incidencia_inmutable"));
        await expect(comoUsuario(app, e.a.perfiles.adminRaiz, (c) => c.query(sql, [id]))).rejects.toMatchObject(sinPermiso);
      }
      await expect(
        comoUsuario(app, e.a.perfiles.adminRaiz, (c) =>
          insertar(c, "incidencia", {
            empresa_id: e.a.empresa,
            jornada_id: id,
            empleado_id: e.a.perfiles.empNorte1,
            tipo: "gps_impreciso",
          }),
        ),
      ).rejects.toMatchObject(sinPermiso);
    });

    it("RN-01: la jornada y la persona son de la misma empresa", async () => {
      const id = await conIncidencia(e.a.perfiles.empNorte1);
      const fila = { empresa_id: e.b.empresa, jornada_id: id, empleado_id: e.b.adminB, tipo: "gps_impreciso" };
      await expect(insertar(su, "incidencia", fila)).rejects.toMatchObject({ code: "23503" });
    });

    it("RNF-08: las funciones internas no están al alcance de la app", async () => {
      await expect(
        comoUsuario(app, e.a.perfiles.adminRaiz, (c) =>
          c.query("SELECT * FROM jornada_turno_programado($1, now())", [e.a.perfiles.empSur]),
        ),
      ).rejects.toMatchObject(sinPermiso);
    });

    it("el nombre del parque se lee aunque haya salido del alcance, nunca el de una jornada ajena", async () => {
      const { adminNorte, empNorte1, empSur } = e.a.perfiles;
      const [suya, ajena] = [await conIncidencia(empNorte1), await conIncidencia(empSur)];
      await su.query("UPDATE jornada SET parque_id = $2 WHERE id = $1", [suya, e.a.parques.pqSur]);
      const { rows } = await comoUsuario(app, adminNorte, (c) =>
        c.query("SELECT * FROM app_jornadas_parque($1)", [[suya, ajena]]),
      );
      expect(rows).toEqual([{ jornada_id: suya, parque: "Parque" }]);
    });
  });

  describe("RN-31: minutos extra", () => {
    const extra = async (id: string) =>
      (await su.query<{ minutos_extra: number }>("SELECT minutos_extra FROM jornada_cumplimiento WHERE id = $1", [id])).rows[0]
        ?.minutos_extra;

    it.each([
      ["truncados hacia abajo", {}, "18:05:59", true, 65],
      ["cero si sale antes de su hora", {}, "16:55:00", true, 0],
      ["cero si marcó la salida fuera del parque", {}, "19:00:00", false, 0],
      ["solo el tiempo trabajado: no cuentan desde antes de entrar", { entrada_en: lunes("19:00:00") }, "21:00:00", true, 120],
      [
        "cero si no había horario",
        { entrada_programada_en: null, salida_programada_en: null, tolerancia_entrada_min: null, tolerancia_salida_min: null },
        "21:00:00",
        true,
        0,
      ],
    ])("%s", async (_caso, cambios, salida, dentro, minutos) => {
      const id = await abrir(cambios);
      expect(await extra(id)).toBe(0);
      await cerrar(id, lunes(salida), 10, dentro);
      expect(await extra(id)).toBe(minutos);
    });

    it("cero si se cerró sin coordenadas: no se sabe si salió del parque", async () => {
      const id = await abrir();
      await cerrar(id, lunes("19:00:00"), null);
      expect(await extra(id)).toBe(0);
    });
  });
});
