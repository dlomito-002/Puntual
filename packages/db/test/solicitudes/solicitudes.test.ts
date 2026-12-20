import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearParque, crearPerfil, insertar } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const sinPermiso = { code: "42501" };
const viola = (constraint: string) => ({ code: "23514", constraint });
const ID_INEXISTENTE = "00000000-0000-0000-0000-000000000009";
const JUSTIFICACION = "Cierre del evento del sábado";
/** Instante del día de las pruebas. */
const a = (hora: string): string => `2026-12-14T${hora}Z`;
const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

interface Datos {
  parque?: string;
  centro?: string;
  inicio?: string;
  fin?: string;
  justificacion?: string;
  jornada?: string | null;
}

describe("Solicitudes de horas extras (B3, B5, C1, RN-22 a RN-30)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;
  let emp: string;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
    emp = e.a.perfiles.empNorte1;
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  const SQL_CREAR = "SELECT app_solicitud_crear($1, $2, $3, $4, $5, $6) AS id";
  const valores = (datos: Datos) => [
    datos.parque ?? e.a.parques.pqNorte1,
    datos.centro ?? e.a.centros.norte1,
    datos.inicio ?? a("18:00"),
    datos.fin ?? a("20:00"),
    datos.justificacion ?? JUSTIFICACION,
    datos.jornada ?? null,
  ];
  const ejecutar = (quien: string | null, sql: string, params: unknown[]) =>
    comoUsuarioConfirmando(app, quien, async (c) => (await c.query<{ id: string }>(sql, params)).rows[0]?.id ?? "");
  const crear = (datos: Datos = {}, quien: string | null = emp) => ejecutar(quien, SQL_CREAR, valores(datos));
  const cancelar = (id: string, quien: string | null = emp) =>
    ejecutar(quien, "SELECT app_solicitud_cancelar($1)", [id]);
  const revisar = (id: string, decision = "aprobada", quien: string | null = e.a.perfiles.adminNorte, comentario: string | null = null) =>
    ejecutar(quien, "SELECT app_solicitud_revisar($1, $2, $3)", [id, decision, comentario]);
  const solicitud = async (id: string) =>
    (await su.query<Record<string, unknown>>("SELECT * FROM solicitud_horas_extras WHERE id = $1", [id])).rows[0] ?? {};
  const jornada = async (cambios: Record<string, unknown> = {}) =>
    (
      await insertar(su, "jornada", {
        empresa_id: e.a.empresa,
        empleado_id: emp,
        parque_id: e.a.parques.pqNorte1,
        entrada_en: a("12:00"),
        entrada_lat: 0,
        entrada_lon: 0,
        entrada_precision_metros: 1,
        entrada_dentro_geocerca: true,
        entrada_parque_lat: 0,
        entrada_parque_lon: 0,
        entrada_parque_radio_metros: 1,
        salida_en: a("20:00"),
        salida_lat: 0,
        salida_lon: 0,
        salida_precision_metros: 1,
        salida_dentro_geocerca: true,
        ...cambios,
      })
    ).id;

  describe("Crear (B3)", () => {
    it("RN-22: nace pendiente, de quien la pide y sin revisor ni comentario", async () => {
      const jornadaId = await jornada();
      const fila = await solicitud(await crear({ jornada: jornadaId }));
      expect(fila).toMatchObject({
        empresa_id: e.a.empresa,
        empleado_id: emp,
        parque_id: e.a.parques.pqNorte1,
        centro_costo_id: e.a.centros.norte1,
        jornada_id: jornadaId,
        inicio: new Date(a("18:00")),
        fin: new Date(a("20:00")),
        justificacion: JUSTIFICACION,
        estado: "pendiente",
        revisado_por: null,
        revisado_en: null,
        comentario_admin: null,
      });
    });

    it("RN-22: ni siquiera el sistema crea una ya resuelta", async () => {
      const fila = {
        empresa_id: e.a.empresa,
        empleado_id: emp,
        parque_id: e.a.parques.pqNorte1,
        centro_costo_id: e.a.centros.norte1,
        inicio: a("18:00"),
        fin: a("20:00"),
        justificacion: JUSTIFICACION,
      };
      await expect(
        insertar(su, "solicitud_horas_extras", {
          ...fila,
          estado: "aprobada",
          revisado_por: e.a.perfiles.adminNorte,
          revisado_en: a("21:00"),
        }),
      ).rejects.toMatchObject(viola("solicitud_nace_pendiente"));
      await expect(insertar(su, "solicitud_horas_extras", { ...fila, comentario_admin: "Sí" })).rejects.toMatchObject(
        viola("solicitud_comentario"),
      );
    });

    it("RP-02 / RN-03: ni de baja, ni con la empresa suspendida, ni sin identidad", async () => {
      await expect(crear({}, null)).rejects.toMatchObject(viola("jornada_persona_activa"));
      const pendiente = await crear();
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [emp]);
      await expect(crear({ inicio: a("01:00"), fin: a("02:00") })).rejects.toMatchObject(viola("jornada_persona_activa"));
      await expect(cancelar(pendiente)).rejects.toMatchObject(viola("jornada_persona_activa"));
      await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.a.empresa]);
      await expect(crear({ parque: e.a.parques.pqSur, centro: e.a.centros.sur }, e.a.perfiles.empSur)).rejects.toMatchObject(
        viola("jornada_persona_activa"),
      );
    });

    it("RN-23: el centro debe estar habilitado y activo para ese lugar", async () => {
      for (const centro of [e.a.centros.norte, e.a.centros.sur, e.b.raiz, ID_INEXISTENTE]) {
        await expect(crear({ centro })).rejects.toMatchObject(viola("solicitud_centro_habilitado"));
      }
      await expect(crear({ centro: e.a.centros.extra, fin: a("19:00") })).resolves.toBeTruthy();
      await su.query("UPDATE parque_centro SET activo = false WHERE parque_id = $1 AND centro_costo_id = $2", [
        e.a.parques.pqNorte1,
        e.a.centros.extra,
      ]);
      await expect(crear({ centro: e.a.centros.extra, inicio: a("19:00") })).rejects.toMatchObject(
        viola("solicitud_centro_habilitado"),
      );
    });

    it("RN-23: si deshabilitan el centro mientras solicita, no entra", async () => {
      await su.query("BEGIN");
      await su.query("UPDATE parque_centro SET activo = false WHERE parque_id = $1 AND centro_costo_id = $2", [
        e.a.parques.pqNorte1,
        e.a.centros.extra,
      ]);
      const intento = crear({ centro: e.a.centros.extra }).catch((error: unknown) => error);
      await esperar(200);
      await su.query("COMMIT");
      expect(await intento).toMatchObject(viola("solicitud_centro_habilitado"));
    });

    it("RP-01: el lugar debe ser de su alcance, o el de la jornada que la respalda", async () => {
      const { pqSur } = e.a.parques;
      const { sur } = e.a.centros;
      for (const parque of [pqSur, e.b.pqB, ID_INEXISTENTE]) {
        await expect(crear({ parque, centro: sur })).rejects.toMatchObject(viola("solicitud_parque_en_alcance"));
      }
      const ajena = await jornada({ empleado_id: e.a.perfiles.empSur, parque_id: pqSur });
      await expect(crear({ parque: pqSur, centro: sur, jornada: ajena })).rejects.toMatchObject(
        viola("solicitud_parque_en_alcance"),
      );
      // La trasladaron después de trabajar allí.
      const propia = await jornada({ parque_id: pqSur });
      await expect(crear({ parque: pqSur, centro: sur, jornada: propia })).resolves.toBeTruthy();
    });

    describe("Centros para imputar las horas de una jornada (B4, RN-23)", () => {
      const centrosDe = (jornadaId: string, quien: string | null = emp) =>
        comoUsuario(app, quien, async (c) =>
          (await c.query<{ id: string }>("SELECT id, codigo, nombre FROM app_jornada_centros($1)", [jornadaId])).rows.map(({ id }) => id),
        );

      it("son los habilitados en su lugar, primero el principal", async () => {
        const { norte1, extra, sur } = e.a.centros;
        const enNorte = await jornada();
        await su.query("UPDATE centro_costo SET nombre = 'AAA' WHERE id = $1", [extra]);
        expect(await centrosDe(enNorte)).toEqual([norte1, extra]);
        await su.query("UPDATE parque_centro SET activo = false WHERE parque_id = $1 AND centro_costo_id = $2", [e.a.parques.pqNorte1, extra]);
        expect(await centrosDe(enNorte)).toEqual([norte1]);
        // La trasladaron después de trabajar allí: puede solicitarlas, así que tiene que poder elegir el centro.
        const lejos = await jornada({ parque_id: e.a.parques.pqSur, entrada_en: "2026-12-13T12:00:00Z", salida_en: "2026-12-13T20:00:00Z" });
        expect(await centrosDe(lejos)).toEqual([sur]);
      });

      it("RP-01: solo de una jornada propia, ni siquiera el admin que puede verla", async () => {
        const ajena = await jornada();
        for (const quien of [e.a.perfiles.adminNorte, e.a.perfiles.empSur, e.b.adminB, null]) {
          expect(await centrosDe(ajena, quien)).toEqual([]);
        }
      });

      it("RP-02: una persona de baja no los ve", async () => {
        const propia = await jornada();
        await su.query("UPDATE perfil SET activo = false WHERE id = $1", [emp]);
        expect(await centrosDe(propia)).toEqual([]);
      });
    });

    it("B3: rechaza un rango vacío, al revés o de más de 24 horas", async () => {
      for (const fin of [a("18:00"), a("17:00"), "2026-12-15T18:00:00.001Z"]) {
        await expect(crear({ fin })).rejects.toMatchObject(viola("solicitud_rango"));
      }
      await expect(crear({ fin: "2026-12-15T18:00:00Z" })).resolves.toBeTruthy();
    });

    it("B3: la justificación tiene de 10 a 2000 caracteres, sin contar los espacios de los extremos", async () => {
      for (const justificacion of ["", "   123456789 \n\t ", "x".repeat(2001)]) {
        await expect(crear({ justificacion })).rejects.toMatchObject(viola("solicitud_justificacion"));
      }
      await expect(crear({ justificacion: ` ${"x".repeat(2000)} ` })).resolves.toBeTruthy();
    });
  });

  describe("Sin solapes (RN-24)", () => {
    it("RN-24: dos solicitudes vivas no se solapan, ni pendientes ni aprobadas", async () => {
      const id = await crear();
      for (const rango of [{}, { inicio: a("19:59"), fin: a("21:00") }, { inicio: a("17:00"), fin: a("23:00") }]) {
        await expect(crear(rango)).rejects.toMatchObject(viola("solicitud_sin_solapes"));
      }
      await revisar(id);
      await expect(crear()).rejects.toMatchObject(viola("solicitud_sin_solapes"));
    });

    it("RN-24: dos seguidas no se solapan, y otra persona puede pedir las mismas horas", async () => {
      await crear();
      await expect(crear({ inicio: a("20:00"), fin: a("21:00") })).resolves.toBeTruthy();
      await expect(crear({ inicio: a("17:00"), fin: a("18:00") })).resolves.toBeTruthy();
      await expect(crear({}, e.a.perfiles.empExtra)).resolves.toBeTruthy();
    });

    it("RN-24: la rechazada y la cancelada liberan el rango", async () => {
      await cancelar(await crear());
      await revisar(await crear(), "rechazada");
      await expect(crear()).resolves.toBeTruthy();
    });

    it("RN-24: tampoco al enviarlas a la vez, ni si escribe el sistema", async () => {
      await otra.query("BEGIN");
      await otra.query("SELECT set_config('app.usuario_id', $1, true)", [emp]);
      const { rows } = await otra.query<{ id: string }>(SQL_CREAR, valores({}));
      const segunda = crear().catch((error: unknown) => error);
      await esperar(200);
      await otra.query("COMMIT");
      expect(await segunda).toMatchObject(viola("solicitud_sin_solapes"));
      await expect(
        su.query(
          `INSERT INTO solicitud_horas_extras (empresa_id, empleado_id, parque_id, centro_costo_id, inicio, fin, justificacion)
           SELECT empresa_id, empleado_id, parque_id, centro_costo_id, inicio, fin, justificacion
             FROM solicitud_horas_extras WHERE id = $1`,
          [rows[0]?.id],
        ),
      ).rejects.toMatchObject({ code: "23P01", constraint: "solicitud_sin_solapes" });
    });
  });

  describe("Jornada que la respalda (RN-25, RN-26)", () => {
    it("RN-25: debe ser propia, estar cerrada y tener la salida dentro de la geocerca", async () => {
      const casos = [
        await jornada({ empleado_id: e.a.perfiles.empExtra }),
        await jornada({ salida_dentro_geocerca: false }),
        await jornada({ salida_lat: null, salida_lon: null, salida_precision_metros: null, salida_dentro_geocerca: null }),
        await jornada({
          salida_en: null,
          salida_lat: null,
          salida_lon: null,
          salida_precision_metros: null,
          salida_dentro_geocerca: null,
        }),
        ID_INEXISTENTE,
      ];
      for (const caso of casos) {
        await expect(crear({ jornada: caso })).rejects.toMatchObject(viola("solicitud_jornada_valida"));
      }
    });

    it("RN-25: el lugar es el de la jornada, aunque la persona tenga los dos en su alcance", async () => {
      const otro = (await crearParque(su, e.a.empresa, e.a.centros.norte1)).id;
      const enOtro = await jornada({ parque_id: otro });
      await expect(crear({ jornada: enOtro })).rejects.toMatchObject(viola("solicitud_jornada_valida"));
      const id = await crear({ parque: otro, jornada: enOtro });
      // Tampoco se puede cambiar el lugar después, ni escribiendo como el sistema.
      await expect(
        su.query("UPDATE solicitud_horas_extras SET parque_id = $2 WHERE id = $1", [id, e.a.parques.pqNorte1]),
      ).rejects.toMatchObject(viola("solicitud_jornada_valida"));
    });

    it("RN-25: el rango cabe entero en la jornada", async () => {
      const id = await jornada();
      for (const rango of [{ fin: a("20:00:00.001") }, { inicio: a("11:59:59.999"), fin: a("13:00") }]) {
        await expect(crear({ ...rango, jornada: id })).rejects.toMatchObject(viola("solicitud_jornada_valida"));
      }
      await expect(crear({ inicio: a("12:00"), fin: a("20:00"), jornada: id })).resolves.toBeTruthy();
    });

    it("RN-25: admite la hora de entrada tal como la da la API, sin microsegundos", async () => {
      const id = await jornada({ entrada_en: a("12:00:00.123456") });
      await expect(crear({ inicio: a("12:00:00.122"), jornada: id })).rejects.toMatchObject(viola("solicitud_jornada_valida"));
      await expect(crear({ inicio: a("12:00:00.123"), jornada: id })).resolves.toBeTruthy();
    });

    it("RN-25: si un ajuste en curso acorta la jornada, la solicitud espera y usa el resultado", async () => {
      const id = await jornada();
      await su.query("BEGIN");
      await su.query("UPDATE jornada SET salida_en = $2 WHERE id = $1", [id, a("19:00")]);
      const intento = crear({ jornada: id }).catch((error: unknown) => error);
      await esperar(200);
      await su.query("COMMIT");
      expect(await intento).toMatchObject(viola("solicitud_jornada_valida"));
    });

    it("RN-26: respalda una sola solicitud viva; rechazarla o cancelarla la libera", async () => {
      const id = await jornada();
      const corta = { jornada: id, inicio: a("12:00"), fin: a("13:00") };
      const primera = await crear({ jornada: id });
      await expect(crear(corta)).rejects.toMatchObject(viola("solicitud_una_por_jornada"));
      await cancelar(primera);
      const segunda = await crear(corta);
      await revisar(segunda, "rechazada");
      const tercera = await crear(corta);
      await revisar(tercera);
      await expect(crear({ jornada: id })).rejects.toMatchObject(viola("solicitud_una_por_jornada"));
    });

    it("RN-26: si un ajuste mueve la salida, conserva su rango y se puede revisar", async () => {
      const jornadaId = await jornada();
      const id = await crear({ jornada: jornadaId });
      await su.query("UPDATE jornada SET salida_en = $2 WHERE id = $1", [jornadaId, a("19:00")]);
      await revisar(id);
      expect(await solicitud(id)).toMatchObject({ estado: "aprobada", fin: new Date(a("20:00")) });
    });
  });

  describe("Cancelar (B5)", () => {
    it("RN-27: solo el dueño, solo si está pendiente, y se conserva sin revisor", async () => {
      const id = await crear();
      for (const otro of [e.a.perfiles.adminNorte, e.a.perfiles.empNorte, e.b.adminB]) {
        await expect(cancelar(id, otro)).rejects.toMatchObject(viola("solicitud_existe"));
      }
      await cancelar(id);
      expect(await solicitud(id)).toMatchObject({ estado: "cancelada", revisado_por: null, revisado_en: null });
      await expect(cancelar(id)).rejects.toMatchObject(viola("solicitud_pendiente"));
      const aprobada = await crear();
      await revisar(aprobada);
      await expect(cancelar(aprobada)).rejects.toMatchObject(viola("solicitud_pendiente"));
    });
  });

  describe("Revisar (C1)", () => {
    it.each(["aprobada", "rechazada"])("RN-28: queda %s con la firma, la hora y el comentario", async (decision) => {
      const id = await crear();
      await revisar(id, decision, e.a.perfiles.adminNorte, "Visto con el cliente");
      expect(await solicitud(id)).toMatchObject({
        estado: decision,
        revisado_por: e.a.perfiles.adminNorte,
        revisado_en: expect.any(Date),
        comentario_admin: "Visto con el cliente",
      });
    });

    it("RN-30: solo un admin, y solo de su subárbol", async () => {
      const delSur = await crear({ parque: e.a.parques.pqSur, centro: e.a.centros.sur }, e.a.perfiles.empSur);
      for (const otro of [e.a.perfiles.adminNorte, e.b.adminB]) {
        await expect(revisar(delSur, "aprobada", otro)).rejects.toMatchObject(viola("solicitud_existe"));
      }
      await expect(revisar(delSur, "aprobada", e.a.perfiles.empNorte)).rejects.toMatchObject(viola("solicitud_solo_admin"));
      await expect(revisar(delSur, "aprobada", null)).rejects.toMatchObject(viola("jornada_persona_activa"));
      await expect(revisar(delSur, "aprobada", e.a.perfiles.adminRaiz)).resolves.toBeDefined();
    });

    it("RN-28: nadie revisa la suya, pero sí otro admin que lo tenga en su subárbol", async () => {
      const { adminNorte, adminRaiz } = e.a.perfiles;
      const propia = await crear({}, adminNorte);
      await expect(revisar(propia, "aprobada", adminNorte)).rejects.toMatchObject(viola("solicitud_no_propia"));
      await expect(revisar(propia, "aprobada", adminRaiz)).resolves.toBeDefined();
    });

    it("RN-27 / RN-30: una cancelada o ya resuelta no se vuelve a revisar", async () => {
      const cancelada = await crear();
      await cancelar(cancelada);
      const aprobada = await crear();
      await revisar(aprobada);
      for (const id of [cancelada, aprobada]) {
        await expect(revisar(id, "rechazada")).rejects.toMatchObject(viola("solicitud_pendiente"));
      }
    });

    it("RN-27: si se cancela mientras la revisan, gana quien llegó primero", async () => {
      const id = await crear();
      await otra.query("BEGIN");
      await otra.query("SELECT set_config('app.usuario_id', $1, true)", [emp]);
      await otra.query("SELECT app_solicitud_cancelar($1)", [id]);
      const revision = revisar(id).catch((error: unknown) => error);
      await esperar(200);
      await otra.query("COMMIT");
      expect(await revision).toMatchObject(viola("solicitud_pendiente"));
      expect(await solicitud(id)).toMatchObject({ estado: "cancelada", revisado_por: null });
    });

    it("RN-29 / RP-02: un admin dado de baja mientras firma no llega a firmar", async () => {
      const id = await crear();
      await su.query("BEGIN");
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [e.a.perfiles.adminNorte]);
      const revision = revisar(id).catch((error: unknown) => error);
      await esperar(200);
      await su.query("COMMIT");
      expect(await revision).toMatchObject(viola("jornada_persona_activa"));
    });

    it("RN-28: solo se revisa para aprobar o rechazar", async () => {
      const id = await crear();
      for (const decision of ["cancelada", "pendiente", "otra"]) {
        await expect(revisar(id, decision)).rejects.toMatchObject({ code: "23514" });
      }
    });
  });

  describe("Integridad aunque escriba el sistema", () => {
    const poner = (id: string, cambios: string) =>
      su.query(`UPDATE solicitud_horas_extras SET ${cambios} WHERE id = $1`, [id]);
    const firma = (admin: string) => `estado = 'aprobada', revisado_en = now(), revisado_por = '${admin}'`;

    it("RN-28: el revisor es un admin activo, de la misma empresa y distinto del solicitante", async () => {
      const { adminRaiz, adminNorte, empNorte } = e.a.perfiles;
      const { id: deBaja } = await crearPerfil(su, e.a.empresa, e.a.centros.raiz, { rol: "admin", activo: false });
      const propia = await crear({}, adminNorte);
      for (const revisor of [empNorte, deBaja, e.b.adminB, adminNorte]) {
        await expect(poner(propia, firma(revisor))).rejects.toMatchObject(viola("solicitud_revisor_valido"));
      }
      await expect(poner(propia, firma(adminRaiz))).resolves.toBeTruthy();
    });

    it("RN-28: firma y fecha van juntas, y solo en las aprobadas o rechazadas", async () => {
      const id = await crear();
      const { adminRaiz } = e.a.perfiles;
      for (const cambios of [
        "estado = 'aprobada'",
        `estado = 'aprobada', revisado_por = '${adminRaiz}'`,
        "estado = 'rechazada', revisado_en = now()",
        `estado = 'cancelada', revisado_en = now(), revisado_por = '${adminRaiz}'`,
        `revisado_en = now(), revisado_por = '${adminRaiz}'`,
      ]) {
        await expect(poner(id, cambios)).rejects.toMatchObject(viola("solicitud_firma"));
      }
      await expect(poner(id, "comentario_admin = 'Ya veremos'")).rejects.toMatchObject(viola("solicitud_comentario"));
      await expect(poner(id, `${firma(adminRaiz)}, comentario_admin = repeat('x', 2001)`)).rejects.toMatchObject(
        viola("solicitud_comentario"),
      );
    });

    it("RN-27: aprobada, rechazada y cancelada son finales, con su firma y su contenido", async () => {
      const aprobada = await crear();
      await revisar(aprobada);
      const cancelada = await crear({ inicio: a("21:00"), fin: a("22:00") });
      await cancelar(cancelada);
      for (const [id, cambios] of [
        [aprobada, "estado = 'pendiente', revisado_por = NULL, revisado_en = NULL"],
        [aprobada, "estado = 'rechazada'"],
        [aprobada, `revisado_por = '${e.a.perfiles.adminRaiz}'`],
        [aprobada, "revisado_en = now()"],
        [aprobada, "comentario_admin = 'Otro'"],
        [cancelada, "estado = 'pendiente'"],
        [aprobada, `fin = '${a("19:00")}'`],
        [aprobada, `inicio = '${a("19:00")}'`],
        [aprobada, "justificacion = 'Una justificación distinta'"],
        [aprobada, `centro_costo_id = '${e.a.centros.extra}'`],
        [aprobada, `jornada_id = '${await jornada()}'`],
      ] as const) {
        await expect(poner(id, cambios)).rejects.toMatchObject(viola("solicitud_estado_final"));
      }
    });

    it("RN-29: la baja del revisor conserva su firma; reasignar la solicitud vuelve a validarlo", async () => {
      const { adminNorte, empNorte } = e.a.perfiles;
      const id = await crear();
      await revisar(id);
      await expect(poner(id, `empleado_id = '${adminNorte}'`)).rejects.toMatchObject(viola("solicitud_revisor_valido"));
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [adminNorte]);
      expect(await solicitud(id)).toMatchObject({ estado: "aprobada", revisado_por: adminNorte });
      await expect(poner(id, `empleado_id = '${empNorte}'`)).rejects.toMatchObject(viola("solicitud_revisor_valido"));
    });

    it("RN-25: reasignarla o mover su rango vuelve a validar la jornada", async () => {
      const id = await crear({ jornada: await jornada() });
      await expect(poner(id, `empleado_id = '${e.a.perfiles.empExtra}'`)).rejects.toMatchObject(viola("solicitud_jornada_valida"));
      await expect(poner(id, `fin = '${a("20:30")}'`)).rejects.toMatchObject(viola("solicitud_jornada_valida"));
    });

    it("RN-01: no enlaza nada de otra empresa", async () => {
      const id = await crear();
      await expect(poner(id, `parque_id = '${e.b.pqB}'`)).rejects.toMatchObject(viola("solicitud_centro_habilitado"));
      await expect(poner(id, `empleado_id = '${e.b.adminB}'`)).rejects.toMatchObject({ code: "23503" });
    });

    it("RN-06 / RN-09 / RNF-09: no se borra, ni su persona, ni el centro habilitado que usó", async () => {
      const id = await crear({ centro: e.a.centros.extra });
      await expect(su.query("DELETE FROM solicitud_horas_extras WHERE id = $1", [id])).rejects.toMatchObject(
        viola("solicitud_no_se_borra"),
      );
      await expect(su.query("DELETE FROM perfil WHERE id = $1", [emp])).rejects.toMatchObject({ code: "23503" });
      const centroUsado = [e.a.parques.pqNorte1, e.a.centros.extra];
      await expect(
        su.query("DELETE FROM parque_centro WHERE parque_id = $1 AND centro_costo_id = $2", centroUsado),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        su.query("UPDATE parque_centro SET activo = false WHERE parque_id = $1 AND centro_costo_id = $2", centroUsado),
      ).resolves.toBeTruthy();
    });
  });

  describe("Permisos", () => {
    const TABLA = "solicitud_horas_extras";
    const visibles = (quien: string | null) =>
      comoUsuario(app, quien, async (c) => (await c.query<{ id: string }>(`SELECT id FROM ${TABLA}`)).rows.map((r) => r.id).sort());

    it("RP-01: cada persona ve las suyas; un admin, las de su subárbol; nadie más", async () => {
      const { empSur, empNorte, adminNorte, adminRaiz } = e.a.perfiles;
      const norte = await crear();
      const sur = await crear({ parque: e.a.parques.pqSur, centro: e.a.centros.sur }, empSur);
      expect(await visibles(emp)).toEqual([norte]);
      expect(await visibles(adminNorte)).toEqual([norte]);
      expect(await visibles(adminRaiz)).toEqual([norte, sur].sort());
      for (const otro of [empNorte, e.b.adminB, null]) {
        expect(await visibles(otro)).toEqual([]);
      }
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [adminNorte]);
      expect(await visibles(adminNorte)).toEqual([]);
    });

    it("RNF-01 / RNF-04: la app no escribe la tabla, tampoco la firma", async () => {
      await crear();
      for (const sql of [
        `INSERT INTO ${TABLA} (estado) VALUES ('aprobada')`,
        `UPDATE ${TABLA} SET revisado_por = empleado_id`,
        `DELETE FROM ${TABLA}`,
      ]) {
        for (const quien of [emp, e.a.perfiles.adminRaiz]) {
          await expect(comoUsuario(app, quien, (c) => c.query(sql))).rejects.toMatchObject(sinPermiso);
        }
      }
    });

    it("B5: los nombres del lugar y del centro se ven en las visibles, aunque salgan del alcance", async () => {
      const id = await crear();
      await su.query("UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [emp, e.a.centros.sur]);
      const lugares = (quien: string) =>
        comoUsuario(app, quien, async (c) => (await c.query("SELECT * FROM app_solicitudes_lugar($1)", [[id]])).rows);
      const esperado = { solicitud_id: id, parque: "Parque", centro_codigo: expect.any(String), centro: "Centro" };
      expect(await lugares(emp)).toEqual([esperado]);
      expect(await lugares(e.a.perfiles.adminRaiz)).toEqual([esperado]);
      for (const otro of [e.a.perfiles.adminNorte, e.a.perfiles.empNorte, e.b.adminB]) {
        expect(await lugares(otro)).toEqual([]);
      }
    });

    it("C8: el nombre de quien revisó se ve en las visibles, aunque esté por encima del admin o ya no trabaje allí", async () => {
      const { adminRaiz, adminNorte, empSur } = e.a.perfiles;
      await su.query("UPDATE perfil SET nombre_completo = 'Eva Ruiz' WHERE id = $1", [adminRaiz]);
      const [revisada, pendiente] = [await crear(), await crear({ inicio: a("21:00"), fin: a("22:00") })];
      await revisar(revisada, "aprobada", adminRaiz);
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [adminRaiz]);
      const revisores = (quien: string | null) =>
        comoUsuario(app, quien, async (c) => (await c.query("SELECT * FROM app_solicitudes_revisor($1)", [[revisada, pendiente]])).rows);
      for (const quien of [emp, adminNorte]) {
        expect(await revisores(quien)).toEqual([{ solicitud_id: revisada, revisor: "Eva Ruiz" }]);
      }
      for (const quien of [empSur, e.b.adminB, adminRaiz, null]) {
        expect(await revisores(quien)).toEqual([]);
      }
    });

    it("RNF-08: PUBLIC no puede ejecutar las funciones de solicitudes", async () => {
      const { rows } = await su.query<{ p: boolean }>(
        "SELECT has_function_privilege('public', oid, 'EXECUTE') AS p FROM pg_proc WHERE proname ~ '^(app_)?solicitud'",
      );
      expect(rows.length).toBeGreaterThanOrEqual(7);
      expect(rows.every((r) => !r.p)).toBe(true);
    });
  });
});
