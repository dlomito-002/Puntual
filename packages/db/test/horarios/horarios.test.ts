import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, insertar } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const viola = (constraint: string) => ({ code: "23514", constraint });
const sinPermiso = { code: "42501" };
const turno = (dia: number, entrada = "08:00", salida = "17:00", cambios: object = {}) => ({
  dia,
  entrada,
  salida,
  toleranciaEntrada: 10,
  toleranciaSalida: 10,
  ...cambios,
});
type Turno = ReturnType<typeof turno>;

describe("Horarios (doc 02, B6, C5)", () => {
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

  const SQL = "SELECT app_horario_guardar($1, $2::jsonb)";
  const guardar = (quien: string | null, persona: string, dias: Turno[]) =>
    comoUsuarioConfirmando(app, quien, (c) => c.query(SQL, [persona, JSON.stringify(dias)]));
  const semana = async (persona: string) =>
    (
      await su.query<{ dia: number; entrada: string; salida: string; te: number; ts: number; activo: boolean }>(
        `SELECT dia_semana AS dia, to_char(hora_entrada, 'HH24:MI') AS entrada, to_char(hora_salida, 'HH24:MI') AS salida,
                tolerancia_entrada_min AS te, tolerancia_salida_min AS ts, activo
           FROM horario WHERE empleado_id = $1 ORDER BY dia_semana`,
        [persona],
      )
    ).rows;
  const fila = (cambios: object = {}) => ({
    empresa_id: e.a.empresa,
    empleado_id: e.a.perfiles.empNorte1,
    dia_semana: 1,
    hora_entrada: "08:00",
    hora_salida: "17:00",
    ...cambios,
  });
  const insertarFila = (cambios: object = {}) => insertar(su, "horario", fila(cambios), "empleado_id");

  describe("Validaciones, escriba quien escriba", () => {
    it("tolerancias de 10 minutos y activo por defecto", async () => {
      await insertarFila();
      expect(await semana(e.a.perfiles.empNorte1)).toEqual([
        { dia: 1, entrada: "08:00", salida: "17:00", te: 10, ts: 10, activo: true },
      ]);
    });

    it("un solo horario por persona y día", async () => {
      await insertarFila();
      await expect(insertarFila({ hora_entrada: "09:00" })).rejects.toMatchObject({ code: "23505" });
      await expect(insertarFila({ dia_semana: 2 })).resolves.toBeTruthy();
    });

    it.each([
      ["el día 0", { dia_semana: 0 }, "horario_dia_semana"],
      ["el día 8", { dia_semana: 8 }, "horario_dia_semana"],
      ["entrada y salida iguales", { hora_salida: "08:00" }, "horario_horas_distintas"],
      ["las 24:00, que son las 00:00 del día siguiente", { hora_salida: "24:00" }, "horario_horas_validas"],
      ["segundos", { hora_entrada: "08:00:30" }, "horario_horas_validas"],
      ["tolerancia de entrada negativa", { tolerancia_entrada_min: -1 }, "horario_tolerancias"],
      ["tolerancia de salida de más de 240 minutos", { tolerancia_salida_min: 241 }, "horario_tolerancias"],
    ])("rechaza %s", async (_caso, cambios, regla) => {
      await expect(insertarFila(cambios)).rejects.toMatchObject(viola(regla));
    });

    it("admite turnos nocturnos y tolerancias de 0 a 240", async () => {
      const cambios = { hora_entrada: "22:00", hora_salida: "06:00", tolerancia_entrada_min: 0, tolerancia_salida_min: 240 };
      await expect(insertarFila(cambios)).resolves.toBeTruthy();
    });

    it("RN-01: la persona es de la misma empresa", async () => {
      await expect(insertarFila({ empleado_id: e.b.adminB })).rejects.toMatchObject({ code: "23503" });
    });
  });

  describe("Guardar la semana (C5)", () => {
    it("crea, cambia y borra los días de una vez", async () => {
      const { adminNorte, empNorte1 } = e.a.perfiles;
      await guardar(adminNorte, empNorte1, [turno(1), turno(2), turno(3)]);
      await guardar(adminNorte, empNorte1, [turno(5, "22:00", "06:00", { toleranciaEntrada: 0 }), turno(1), turno(2, "09:00")]);
      expect(await semana(empNorte1)).toEqual([
        { dia: 1, entrada: "08:00", salida: "17:00", te: 10, ts: 10, activo: true },
        { dia: 2, entrada: "09:00", salida: "17:00", te: 10, ts: 10, activo: true },
        { dia: 5, entrada: "22:00", salida: "06:00", te: 0, ts: 10, activo: true },
      ]);
      await guardar(adminNorte, empNorte1, []);
      expect(await semana(empNorte1)).toEqual([]);
    });

    it("no toca los días que no cambian, y deja quién cambió los demás", async () => {
      const { adminRaiz, adminNorte, empNorte1 } = e.a.perfiles;
      await guardar(adminRaiz, empNorte1, [turno(1), turno(2)]);
      await guardar(adminNorte, empNorte1, [turno(1), turno(2, "09:00")]);
      const { rows } = await su.query("SELECT actualizado_por FROM horario WHERE empleado_id = $1 ORDER BY dia_semana", [empNorte1]);
      expect(rows).toEqual([{ actualizado_por: adminRaiz }, { actualizado_por: adminNorte }]);
    });

    it.each([
      ["NULL", null, viola("horario_dias")],
      ["null de JSON", "null", viola("horario_dias")],
      ["un objeto", JSON.stringify(turno(1)), viola("horario_dias")],
      ["un turno sin día", JSON.stringify([{ ...turno(1), dia: undefined }]), { code: "23502" }],
      ["un turno sin tolerancia", JSON.stringify([{ ...turno(1), toleranciaSalida: undefined }]), { code: "23502" }],
      ["el mismo día dos veces", JSON.stringify([turno(1), turno(1, "09:00")]), { code: "21000" }],
    ])("rechaza %s sin borrar la semana", async (_caso, dias, error) => {
      const { adminNorte, empNorte1 } = e.a.perfiles;
      await guardar(adminNorte, empNorte1, [turno(3)]);
      const intento = comoUsuarioConfirmando(app, adminNorte, (c) => c.query(SQL, [empNorte1, dias]));
      await expect(intento).rejects.toMatchObject(error);
      expect((await semana(empNorte1)).map(({ dia }) => dia)).toEqual([3]);
    });

    it("solo un admin, y solo de su subárbol; el suyo también", async () => {
      const { adminRaiz, adminNorte, empNorte, empNorte1, empSur } = e.a.perfiles;
      await expect(guardar(empNorte1, empNorte1, [turno(1)])).rejects.toMatchObject(viola("horario_solo_admin"));
      await expect(guardar(empNorte, empNorte1, [turno(1)])).rejects.toMatchObject(viola("horario_solo_admin"));
      await expect(guardar(null, empNorte1, [turno(1)])).rejects.toMatchObject(viola("horario_solo_admin"));
      for (const ajena of [empSur, adminRaiz, e.b.adminB, "00000000-0000-0000-0000-000000000009"]) {
        await expect(guardar(adminNorte, ajena, [turno(1)])).rejects.toMatchObject(viola("horario_persona_en_alcance"));
      }
      await guardar(adminNorte, adminNorte, [turno(1)]);
      expect(await semana(adminNorte)).toHaveLength(1);
    });

    it.each([
      ["degradado", "rol = 'empleado'"],
      ["de baja", "activo = false"],
    ])("RP-02 / RP-03: un admin %s ya no guarda, aunque ocurra mientras guarda", async (_caso, cambio) => {
      const { adminNorte, empNorte1 } = e.a.perfiles;
      await su.query("BEGIN");
      await su.query(`UPDATE perfil SET ${cambio} WHERE id = $1`, [adminNorte]);
      const intento = guardar(adminNorte, empNorte1, [turno(1)]).catch((error: unknown) => error);
      await new Promise((seguir) => setTimeout(seguir, 100));
      await su.query("COMMIT");
      expect(await intento).toMatchObject(viola("horario_solo_admin"));
    });

    it("RP-01: si la trasladan fuera del subárbol mientras guarda, no entra", async () => {
      const { adminNorte, empNorte1 } = e.a.perfiles;
      await su.query("BEGIN");
      await su.query("UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [empNorte1, e.a.centros.sur]);
      const intento = guardar(adminNorte, empNorte1, [turno(1)]).catch((error: unknown) => error);
      await new Promise((seguir) => setTimeout(seguir, 100));
      await su.query("COMMIT");
      expect(await intento).toMatchObject(viola("horario_persona_en_alcance"));
    });

    it("RP-01: quien no puede cambiarlo tampoco bloquea a la persona mientras tanto", async () => {
      const { adminNorte, empNorte1, empSur } = e.a.perfiles;
      for (const [quien, persona] of [[empNorte1, empSur], [adminNorte, e.b.adminB]] as const) {
        await su.query("BEGIN");
        await su.query("SELECT 1 FROM perfil WHERE id = $1 FOR UPDATE", [persona]);
        // Con la persona bloqueada por otro, responde sin esperar.
        await app.query("SET lock_timeout = '500ms'");
        try {
          await expect(guardar(quien, persona, [turno(1)])).rejects.toMatchObject({ code: "23514" });
        } finally {
          await app.query("RESET lock_timeout");
          await su.query("ROLLBACK");
        }
      }
    });

    it("dos admins a la vez: queda la semana de uno entera, nunca una mezcla", async () => {
      const { adminRaiz, adminNorte, empNorte1 } = e.a.perfiles;
      const conOtra = comoUsuarioConfirmando(otra, adminRaiz, (c) => c.query(SQL, [empNorte1, JSON.stringify([turno(1), turno(2)])]));
      await Promise.all([conOtra, guardar(adminNorte, empNorte1, [turno(3), turno(4)])]);
      expect([[1, 2], [3, 4]]).toContainEqual((await semana(empNorte1)).map(({ dia }) => dia));
    });

    it("dos admins que se cambian el horario mutuamente no se bloquean", async () => {
      const { adminRaiz, adminNorte } = e.a.perfiles;
      await su.query("UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [adminNorte, e.a.centros.raiz]);
      for (let i = 0; i < 10; i += 1) {
        await Promise.all([
          guardar(adminNorte, adminRaiz, [turno((i % 7) + 1)]),
          comoUsuarioConfirmando(otra, adminRaiz, (c) => c.query(SQL, [adminNorte, JSON.stringify([turno((i % 7) + 1)])])),
        ]);
      }
      expect(await semana(adminRaiz)).toHaveLength(1);
    });
  });

  describe("Lectura y permisos", () => {
    it("RP-01: cada persona ve el suyo; un admin, los de su subárbol; nadie más", async () => {
      const { adminRaiz, adminNorte, empNorte, empNorte1, empSur } = e.a.perfiles;
      await insertarFila();
      await insertarFila({ empleado_id: empSur });
      const ve = (quien: string | null) =>
        comoUsuario(app, quien, async (c) =>
          (await c.query<{ empleado_id: string }>("SELECT empleado_id FROM horario")).rows.map((r) => r.empleado_id).sort(),
        );
      expect(await ve(empNorte1)).toEqual([empNorte1]);
      expect(await ve(adminNorte)).toEqual([empNorte1]);
      expect(await ve(adminRaiz)).toEqual([empNorte1, empSur].sort());
      for (const quien of [empNorte, e.b.adminB, null]) {
        expect(await ve(quien)).toEqual([]);
      }
    });

    it("RNF-01: la app no escribe la tabla directamente", async () => {
      await insertarFila();
      for (const sql of [
        "INSERT INTO horario SELECT * FROM horario",
        "UPDATE horario SET tolerancia_entrada_min = 240",
        "DELETE FROM horario",
      ]) {
        await expect(comoUsuario(app, e.a.perfiles.adminRaiz, (c) => c.query(sql))).rejects.toMatchObject(sinPermiso);
      }
    });

    it("RNF-08: PUBLIC no puede ejecutar la función", async () => {
      const { rows } = await su.query("SELECT has_function_privilege('public', 'app_horario_guardar(uuid, jsonb)', 'EXECUTE') AS puede");
      expect(rows).toEqual([{ puede: false }]);
    });

    it("RNF-14: avisa de cada persona cuyo horario cambia, y solo si cambia", async () => {
      const { adminNorte, empNorte1 } = e.a.perfiles;
      let avisos: unknown[] = [];
      otra.on("notification", ({ payload }) => {
        const aviso = JSON.parse(payload ?? "null") as { empresa: string };
        avisos = aviso.empresa === e.a.empresa ? [...avisos, aviso] : avisos;
      });
      await otra.query("LISTEN carrousel_cambios");
      const recibidos = async () => {
        await otra.query("SELECT 1");
        await new Promise((seguir) => setImmediate(seguir));
        return avisos.length;
      };
      await guardar(adminNorte, empNorte1, [turno(1), turno(2)]);
      expect(await recibidos()).toBe(1);
      expect(avisos).toEqual([{ tema: "horarios", persona: empNorte1, empresa: e.a.empresa }]);
      await guardar(adminNorte, empNorte1, [turno(1), turno(2)]);
      expect(await recibidos()).toBe(1);
      await guardar(adminNorte, empNorte1, [turno(1)]);
      expect(await recibidos()).toBe(2);
      await otra.query("UNLISTEN *");
    });
  });
});
