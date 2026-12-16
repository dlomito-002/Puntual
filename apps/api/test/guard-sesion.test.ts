import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NOMBRE_COOKIE_SESION } from "../src/autenticacion/token-sesion.js";
import { conectarSuperusuario, crearEquipo, crearSesion, levantarApp, type Equipo } from "./apoyo.js";

describe("Guard de sesión y GET /yo", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;

  beforeAll(async () => {
    su = await conectarSuperusuario();
    app = await levantarApp();
    equipo = await crearEquipo(su);
  });

  afterAll(async () => {
    await app.close();
    await su.end();
  });

  const pedirYo = (cookie?: string) =>
    app.inject({ method: "GET", url: "/yo", ...(cookie ? { headers: { cookie } } : {}) });

  it("GET /salud es pública", async () => {
    const r = await app.inject({ method: "GET", url: "/salud" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true, datos: { estado: "ok" } });
  });

  it("A5: devuelve el perfil vigente con el formato de respuesta común", async () => {
    const r = await pedirYo(await crearSesion(su, equipo.empleado));
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      ok: true,
      datos: {
        id: equipo.empleado,
        email: expect.stringContaining("@ejemplo.test"),
        nombreCompleto: "Persona API",
        rol: "empleado",
        centroCostoId: equipo.rama,
        empresa: { id: equipo.empresa, nombre: "Empresa API", zonaHoraria: "America/Guatemala" },
      },
    });
  });

  describe("RP-01: sin sesión válida no hay acceso", () => {
    it.each([
      ["sin cookie", undefined, "SIN_SESION"],
      ["con un token que no existe", `${NOMBRE_COOKIE_SESION}=${Buffer.alloc(32).toString("base64url")}`, "SESION_INVALIDA"],
      ["con un token mal formado", `${NOMBRE_COOKIE_SESION}=%%%`, "SESION_INVALIDA"],
    ])("responde 401 %s", async (_caso, cookie, codigo) => {
      const r = await pedirYo(cookie);
      expect(r.statusCode).toBe(401);
      expect(r.json()).toEqual({ ok: false, error: { codigo, mensaje: expect.any(String) } });
    });

    it("responde 401 con una sesión caducada", async () => {
      const cookie = await crearSesion(su, equipo.empleado, {
        empresaId: equipo.empresa,
        rol: "empleado",
        centroCostoId: equipo.rama,
        expiraEn: new Date(Date.now() - 1000).toISOString(),
      });
      expect((await pedirYo(cookie)).statusCode).toBe(401);
    });
  });

  describe("A5: estados de acceso", () => {
    it("una cuenta sin perfil recibe 403 SIN_PERFIL", async () => {
      const { rows } = await su.query<{ id: string }>(
        "INSERT INTO cuenta (email, nombre) VALUES ($1, 'Sin perfil') RETURNING id",
        [`sin-perfil-${randomUUID().slice(0, 8)}@ejemplo.test`],
      );
      const cuenta = rows[0]?.id ?? "";
      const cookie = await crearSesion(su, cuenta, { empresaId: null, rol: null, centroCostoId: null });
      const r = await pedirYo(cookie);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.codigo).toBe("SIN_PERFIL");
    });

    it("RP-02: un perfil inactivo recibe 403 ACCESO_BLOQUEADO", async () => {
      const e = await crearEquipo(su);
      const cookie = await crearSesion(su, e.empleado);
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [e.empleado]);
      const r = await pedirYo(cookie);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.codigo).toBe("ACCESO_BLOQUEADO");
    });

    it("RN-03: con la empresa inactiva recibe 403 ACCESO_BLOQUEADO", async () => {
      const e = await crearEquipo(su);
      const cookie = await crearSesion(su, e.admin);
      await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.empresa]);
      expect((await pedirYo(cookie)).json().error.codigo).toBe("ACCESO_BLOQUEADO");
    });
  });

  describe("RNF-03 / RP-03: una sesión antigua no conserva privilegios", () => {
    it("degradar a un admin invalida su sesión en la siguiente petición", async () => {
      const e = await crearEquipo(su);
      const cookie = await crearSesion(su, e.admin);
      expect((await pedirYo(cookie)).statusCode).toBe(200);

      await su.query("UPDATE perfil SET rol = 'empleado' WHERE id = $1", [e.admin]);

      const r = await pedirYo(cookie);
      expect(r.statusCode).toBe(401);
      expect(r.json().error.codigo).toBe("SESION_OBSOLETA");
      // La sesión quedó revocada: ya no existe.
      expect((await pedirYo(cookie)).json().error.codigo).toBe("SESION_INVALIDA");
    });

    it("trasladar a una persona de centro invalida su sesión", async () => {
      const e = await crearEquipo(su);
      const cookie = await crearSesion(su, e.empleado);
      await su.query("UPDATE perfil SET centro_costo_id = $1 WHERE id = $2", [e.raiz, e.empleado]);
      expect((await pedirYo(cookie)).json().error.codigo).toBe("SESION_OBSOLETA");
    });
  });

  it("RNF-07: una ruta inexistente responde con el formato de error común", async () => {
    const r = await app.inject({ method: "GET", url: "/no-existe", headers: { cookie: await crearSesion(su, equipo.admin) } });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ ok: false, error: { codigo: "NO_ENCONTRADO", mensaje: expect.any(String) } });
  });
});
