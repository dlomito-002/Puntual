import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REPORTE_MAXIMO } from "../src/solicitudes/reporte.repositorio.js";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, hacerSuperadmin, levantarApp } from "./apoyo.js";
import { crearParqueDe, el, iso } from "./jornada-de-prueba.js";

const DICIEMBRE = "?desde=2026-12-01&hasta=2026-12-31";

interface OpcionesSolicitud {
  de?: Equipo;
  persona?: string;
  lugar?: string;
  estado?: string;
  revisor?: string | null;
}

describe("Reporte de horas extras (C8)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let admin: string;
  let empleado: string;
  let parque: string;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    [admin, empleado] = await Promise.all([crearSesion(su, equipo.admin), crearSesion(su, equipo.empleado)]);
    parque = await crearParqueDe(su, equipo);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  /** Una solicitud pendiente de una hora, o ya resuelta si se dice quién la revisó. */
  const solicitud = async (
    inicio: string,
    { de = equipo, persona = de.empleado, lugar = parque, estado = "pendiente", revisor = null }: OpcionesSolicitud = {},
  ): Promise<string> => {
    const { rows } = await su.query<{ id: string }>(
      `INSERT INTO solicitud_horas_extras (empresa_id, empleado_id, parque_id, centro_costo_id, inicio, fin, justificacion)
       VALUES ($1, $2, $3, $4, $5, $5::timestamptz + interval '1 hour', 'Cierre del evento') RETURNING id`,
      [de.empresa, persona, lugar, de.rama, inicio],
    );
    const id = rows[0]?.id ?? "";
    if (estado !== "pendiente") {
      await su.query(
        "UPDATE solicitud_horas_extras SET estado = $2, revisado_por = $3, revisado_en = CASE WHEN $3::uuid IS NULL THEN NULL ELSE now() END WHERE id = $1",
        [id, estado, revisor],
      );
    }
    return id;
  };
  const pedir = async (consulta = DICIEMBRE, cookie = admin) => {
    const r = await app.inject({ method: "GET", url: `/solicitudes/reporte${consulta}`, headers: { cookie } });
    const { datos, error } = r.json<{ datos: { id: string }[]; error?: { codigo: string } }>();
    return { estado: r.statusCode, datos, codigo: error?.codigo };
  };
  const ids = async (consulta?: string, cookie?: string) => (await pedir(consulta, cookie)).datos.map(({ id }) => id);

  it("trae quién, dónde, a qué centro, cuándo, el estado y quién la revisó, la más reciente primero", async () => {
    await su.query("UPDATE perfil SET nombre_completo = 'Eva Ruiz' WHERE id = $1", [equipo.admin]);
    const aprobada = await solicitud(el(14, "17:00"), { estado: "aprobada", revisor: equipo.admin });
    const cancelada = await solicitud(el(15, "17:00"), { estado: "cancelada" });
    const pendiente = await solicitud(el(16, "17:00"));
    const comun = {
      empleado: { id: equipo.empleado, nombre: "Persona API" },
      parque: { id: parque, nombre: "Parque Central" },
      centro: { id: equipo.rama, codigo: expect.stringMatching(/^CC-/), nombre: "Centro" },
      revisor: null,
    };
    expect(await pedir()).toEqual({
      estado: 200,
      datos: [
        { ...comun, id: pendiente, estado: "pendiente", inicio: iso(el(16, "17:00")), fin: iso(el(16, "18:00")) },
        { ...comun, id: cancelada, estado: "cancelada", inicio: iso(el(15, "17:00")), fin: iso(el(15, "18:00")) },
        {
          ...comun,
          id: aprobada,
          estado: "aprobada",
          inicio: iso(el(14, "17:00")),
          fin: iso(el(14, "18:00")),
          revisor: "Eva Ruiz",
        },
      ],
    });
  });

  it("RN-33: los días son los de la empresa, y cada solicitud cuenta en el día en que empieza", async () => {
    await solicitud(el(13, "23:59"));
    const primera = await solicitud(el(14, "00:00"), { persona: equipo.admin });
    const ultima = await solicitud(el(15, "23:30"));
    await solicitud(el(16, "00:00"), { persona: equipo.admin });
    expect(await ids("?desde=2026-12-14&hasta=2026-12-15")).toEqual([ultima, primera]);
    expect(await ids("?desde=2026-12-14&hasta=2026-12-14")).toEqual([primera]);
    await su.query("UPDATE empresa SET zona_horaria = 'UTC' WHERE id = $1", [equipo.empresa]);
    expect(await ids("?desde=2026-12-15&hasta=2026-12-15")).toEqual([]);
    expect(await ids("?desde=2026-12-16&hasta=2026-12-16")).toHaveLength(2);
  });

  it("RNF-15: si la medianoche se repite al atrasar la hora, la primera ya es del día nuevo", async () => {
    await su.query("UPDATE empresa SET zona_horaria = 'America/Havana' WHERE id = $1", [equipo.empresa]);
    const antes = await solicitud("2026-11-01T02:30:00Z");
    const repetida = await solicitud("2026-11-01T04:30:00Z");
    expect(await ids("?desde=2026-11-01&hasta=2026-11-01")).toEqual([repetida]);
    expect(await ids("?desde=2026-10-31&hasta=2026-10-31")).toEqual([antes]);
  });

  it.each(["Pacific/Kiritimati", "Etc/GMT+12"])("RN-33: también en el extremo de los husos, %s", async (zona) => {
    await su.query("UPDATE empresa SET zona_horaria = $2 WHERE id = $1", [equipo.empresa, zona]);
    const { rows } = await su.query<{ inicio: string; fin: string }>(
      `SELECT ('2026-11-10 00:00'::timestamp AT TIME ZONE $1)::text AS inicio, ('2026-11-10 23:59'::timestamp AT TIME ZONE $1)::text AS fin`,
      [zona],
    );
    const primera = await solicitud(rows[0]?.inicio ?? "");
    const ultima = await solicitud(rows[0]?.fin ?? "");
    expect(await ids("?desde=2026-11-10&hasta=2026-11-10")).toEqual([ultima, primera]);
  });

  it("RNF-05: un admin ve las de su subárbol, también las suyas y las de quien ya no está; un super admin, todas", async () => {
    const suya = await solicitud(el(10, "17:00"), { persona: equipo.admin });
    const deBaja = await solicitud(el(11, "17:00"));
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [equipo.empleado]);
    const otra = await crearEquipo(su);
    await solicitud(el(12, "17:00"), { de: otra, lugar: await crearParqueDe(su, otra) });
    expect(await ids()).toEqual([deBaja, suya]);

    await su.query("UPDATE perfil SET centro_costo_id = $1 WHERE id = $2", [equipo.rama, equipo.admin]);
    await su.query("UPDATE perfil SET centro_costo_id = $1 WHERE id = $2", [equipo.raiz, equipo.empleado]);
    expect(await ids(DICIEMBRE, await crearSesion(su, equipo.admin))).toEqual([suya]);
    await hacerSuperadmin(su, equipo.admin);
    expect(await ids(DICIEMBRE, await crearSesion(su, equipo.admin))).toEqual([deBaja, suya]);
  });

  it("RP-01: es de admin, y sin sesión no hay nada", async () => {
    expect(await pedir(DICIEMBRE, empleado)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
    expect((await app.inject({ method: "GET", url: `/solicitudes/reporte${DICIEMBRE}` })).statusCode).toBe(401);
  });

  it.each([
    "",
    "?desde=2026-12-01",
    "?hasta=2026-12-31",
    "?desde=2026-12-02&hasta=2026-12-01",
    "?desde=2026-02-30&hasta=2026-03-01",
    "?desde=0000-01-01&hasta=2026-12-31",
    "?desde=2026-12-01T00:00&hasta=2026-12-31",
    "?desde=2026-12-01&desde=2026-12-02&hasta=2026-12-31",
    `${DICIEMBRE}&estado=aprobada`,
  ])("rechaza un periodo que no vale: «%s»", async (consulta) => {
    expect(await pedir(consulta)).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
  });

  it("admite el periodo más largo que se puede escribir", async () => {
    const id = await solicitud(el(14, "17:00"));
    expect(await ids("?desde=0001-01-01&hasta=9999-12-31")).toEqual([id]);
  });

  it("si no caben todas lo dice: unos totales incompletos engañarían", async () => {
    const minutos = (desde: number, hasta: number) =>
      su.query(
        `INSERT INTO solicitud_horas_extras (empresa_id, empleado_id, parque_id, centro_costo_id, inicio, fin, justificacion)
         SELECT $1, $2, $3, $4, $5::timestamptz + n * interval '1 minute', $5::timestamptz + (n + 1) * interval '1 minute', 'Cierre del evento'
           FROM generate_series($6::int, $7::int) n`,
        [equipo.empresa, equipo.empleado, parque, equipo.rama, el(10, "00:00"), desde, hasta],
      );
    await minutos(1, REPORTE_MAXIMO);
    expect(await ids()).toHaveLength(REPORTE_MAXIMO);
    await minutos(REPORTE_MAXIMO + 1, REPORTE_MAXIMO + 1);
    expect(await pedir()).toMatchObject({ estado: 400, codigo: "REPORTE_DEMASIADO_GRANDE" });
    expect(await pedir("?desde=2026-12-10&hasta=2026-12-11")).toMatchObject({ estado: 200 });
  });
});
