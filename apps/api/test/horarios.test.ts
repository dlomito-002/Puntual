import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp } from "./apoyo.js";

const turno = (dia: number, cambios: object = {}) => ({
  dia,
  entrada: "08:00",
  salida: "17:00",
  toleranciaEntrada: 10,
  toleranciaSalida: 10,
  ...cambios,
});

describe("Horarios y equipo (B6, C4, C5)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let empleado: string;
  let admin: string;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    empleado = await crearSesion(su, equipo.empleado);
    admin = await crearSesion(su, equipo.admin);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const pedir = async (method: "GET" | "PUT", url: string, cookie: string, payload?: object) => {
    const r = await app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
    const { datos, error } = r.json<{ datos?: unknown; error?: { codigo: string } }>();
    return { estado: r.statusCode, datos, codigo: error?.codigo };
  };
  const guardar = (dias: unknown, { persona = equipo.empleado, cookie = admin } = {}) =>
    pedir("PUT", `/equipo/${persona}/horario`, cookie, { dias });

  it("C5 / B6: el admin guarda la semana y la persona la ve ordenada desde el lunes", async () => {
    const nocturno = turno(6, { entrada: "22:00", salida: "06:00", toleranciaEntrada: 0, toleranciaSalida: 240 });
    expect(await guardar([nocturno, turno(1)])).toMatchObject({ estado: 200, datos: [turno(1), nocturno] });
    expect((await pedir("GET", "/horario", empleado)).datos).toEqual([turno(1), nocturno]);
    expect((await pedir("GET", `/equipo/${equipo.empleado}/horario`, admin)).datos).toEqual([turno(1), nocturno]);
    expect((await guardar([])).datos).toEqual([]);
    expect((await pedir("GET", "/horario", empleado)).datos).toEqual([]);
  });

  it("un día inactivo no cuenta como horario, y guardarlo lo reactiva", async () => {
    await guardar([turno(1), turno(2)]);
    await su.query("UPDATE horario SET activo = false WHERE empleado_id = $1 AND dia_semana = 2", [equipo.empleado]);
    expect((await pedir("GET", "/horario", empleado)).datos).toEqual([turno(1)]);
    expect((await pedir("GET", "/equipo", admin)).datos).toContainEqual(
      expect.objectContaining({ id: equipo.empleado, diasConHorario: 1 }),
    );
    expect((await guardar([turno(1), turno(2)])).datos).toEqual([turno(1), turno(2)]);
  });

  it("C4: el equipo son las personas activas del subárbol, con su centro y cuántos días tienen horario", async () => {
    await guardar([turno(1), turno(2)]);
    const { datos } = await pedir("GET", "/equipo", admin);
    expect(datos).toHaveLength(2);
    expect(datos).toContainEqual({
      id: equipo.empleado,
      nombre: "Persona API",
      centro: { id: equipo.rama, codigo: expect.stringMatching(/^CC-/), nombre: "Centro" },
      diasConHorario: 2,
    });
    expect(datos).toContainEqual(expect.objectContaining({ id: equipo.admin, diasConHorario: 0 }));
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [equipo.empleado]);
    expect((await pedir("GET", "/equipo", admin)).datos).toHaveLength(1);
  });

  it("RP-01: un empleado no ve el equipo ni cambia horarios, tampoco el suyo", async () => {
    for (const url of ["/equipo", `/equipo/${equipo.empleado}/horario`]) {
      expect(await pedir("GET", url, empleado)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
    }
    expect(await guardar([turno(1)], { cookie: empleado })).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
  });

  it("RP-01: fuera del subárbol responde como si la persona no existiera", async () => {
    const ajeno = await crearEquipo(su);
    for (const persona of [ajeno.empleado, "00000000-0000-4000-8000-000000000009"]) {
      expect(await pedir("GET", `/equipo/${persona}/horario`, admin)).toMatchObject({ estado: 404, codigo: "NO_ENCONTRADO" });
      expect(await guardar([turno(1)], { persona })).toMatchObject({ estado: 404, codigo: "NO_ENCONTRADO" });
    }
  });

  it.each([
    ["un día que no existe", [turno(8)]],
    ["el mismo día dos veces", [turno(1), turno(1, { entrada: "09:00" })]],
    ["entrada y salida iguales", [turno(1, { salida: "08:00" })]],
    ["las 24:00", [turno(1, { salida: "24:00" })]],
    ["una hora sin ceros", [turno(1, { entrada: "8:00" })]],
    ["una tolerancia de más de 240 minutos", [turno(1, { toleranciaEntrada: 241 })]],
    ["una tolerancia con decimales", [turno(1, { toleranciaSalida: 1.5 })]],
    ["campos que no tocan", [turno(1, { empresaId: "x" })]],
    ["algo que no es una lista", turno(1)],
  ])("rechaza %s sin cambiar lo que había", async (_caso, dias) => {
    await guardar([turno(3)]);
    expect(await guardar(dias)).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
    expect((await pedir("GET", "/horario", empleado)).datos).toEqual([turno(3)]);
  });
});
