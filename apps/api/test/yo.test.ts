import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asignarPerfil, conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp } from "./apoyo.js";

describe("RN-28: alguien puede revisar las horas extras de la persona", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  async function tieneRevisor(persona: string): Promise<boolean> {
    const r = await app.inject({ method: "GET", url: "/yo", headers: { cookie: await crearSesion(su, persona) } });
    expect(r.statusCode).toBe(200);
    return r.json<{ datos: { tieneRevisor: boolean } }>().datos.tieneRevisor;
  }
  async function crearAdmin(centro: string): Promise<string> {
    const email = `admin-${crypto.randomUUID().slice(0, 8)}@ejemplo.test`;
    const { rows } = await su.query<{ id: string }>("INSERT INTO cuenta (email, nombre) VALUES ($1, 'Otro') RETURNING id", [email]);
    return asignarPerfil(su, rows[0]?.id ?? "", { empresa: equipo.empresa, centro, rol: "admin", email });
  }

  it("a un empleado se las revisa el admin de su rama", async () => {
    expect(await tieneRevisor(equipo.empleado)).toBe(true);
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [equipo.admin]);
    expect(await tieneRevisor(equipo.empleado)).toBe(false);
  });

  it("al único admin principal, nadie; no cuentan los admins de debajo, los de baja ni los de otra empresa", async () => {
    await crearAdmin(equipo.rama);
    await crearEquipo(su);
    expect(await tieneRevisor(equipo.admin)).toBe(false);
    const otro = await crearAdmin(equipo.raiz);
    expect(await tieneRevisor(equipo.admin)).toBe(true);
    expect(await tieneRevisor(otro)).toBe(true);
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [otro]);
    expect(await tieneRevisor(equipo.admin)).toBe(false);
  });

  it("a un admin intermedio se las revisa el principal", async () => {
    expect(await tieneRevisor(await crearAdmin(equipo.rama))).toBe(true);
  });
});
