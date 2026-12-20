import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asignarPerfil, conectarSuperusuario, crearEquipo, crearSesion, type Equipo, levantarApp, sufijo } from "./apoyo.js";

describe("Super admin de la empresa (doc 03)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let superadmin: string;
  let cookie: string;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    superadmin = await personaDeLaRama("superadmin");
    cookie = await crearSesion(su, superadmin);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  async function personaDeLaRama(rol: string): Promise<string> {
    const email = `super-${sufijo()}@ejemplo.test`;
    const { rows } = await su.query<{ id: string }>("INSERT INTO cuenta (email, nombre) VALUES ($1, 'Persona') RETURNING id", [email]);
    return asignarPerfil(su, rows[0]?.id ?? "", { empresa: equipo.empresa, centro: equipo.rama, rol, email });
  }
  const ids = async (url: string, sesion = cookie): Promise<string[]> => {
    const r = await app.inject({ method: "GET", url, headers: { cookie: sesion } });
    expect(r.statusCode).toBe(200);
    return r
      .json<{ datos: { id: string }[] }>()
      .datos.map(({ id }) => id)
      .sort();
  };

  it("entra a las pantallas del admin y ve a toda la empresa, aunque su centro sea una rama", async () => {
    const adminDeRama = await personaDeLaRama("admin");
    const deLaRama = [equipo.empleado, superadmin, adminDeRama];
    expect(await ids("/equipo")).toEqual([...deLaRama, equipo.admin].sort());
    expect(await ids("/centros")).toEqual([equipo.raiz, equipo.rama].sort());
    const suya = await crearSesion(su, adminDeRama);
    expect(await ids("/equipo", suya)).toEqual(deLaRama.sort());
    expect(await ids("/centros", suya)).toEqual([equipo.rama]);
  });

  it("su estado y su perfil dicen su rol", async () => {
    const pedir = async (url: string) => (await app.inject({ method: "GET", url, headers: { cookie } })).json<unknown>();
    expect(await pedir("/auth/estado")).toMatchObject({ datos: { estado: "activo", rol: "superadmin" } });
    expect(await pedir("/yo")).toMatchObject({ datos: { rol: "superadmin", centroCostoId: equipo.rama, tieneRevisor: true } });
  });
});
