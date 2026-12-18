import { createHash, randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  comoUsuario,
  conectar,
  conectarComoApp,
  crearCentro,
  crearCuenta,
  crearEmpresa,
  crearPerfil,
  insertar,
} from "../apoyo.js";

const hashDe = (token: Buffer): Buffer => createHash("sha256").update(token).digest();

const UNA_HORA = "1 hour";

describe("Sesiones y estado de acceso", () => {
  let su: pg.Client;
  let app: pg.Client;
  let empresa: string;
  let centro: string;

  beforeAll(async () => {
    su = await conectar();
    app = await conectarComoApp();
    empresa = (await crearEmpresa(su)).id;
    centro = (await crearCentro(su, empresa)).id;
  });

  afterAll(async () => {
    await app.end();
    await su.end();
  });

  async function crearSesion(usuarioId: string, expiraEn = `now() + interval '${UNA_HORA}'`): Promise<Buffer> {
    const token = randomBytes(32);
    await su.query(
      `INSERT INTO sesion (token_hash, usuario_id, empresa_id, rol, centro_costo_id, creado_en, expira_en)
       VALUES ($1, $2, $3, 'empleado', $4, now() - interval '2 hours', ${expiraEn})`,
      [hashDe(token), usuarioId, empresa, centro],
    );
    return token;
  }

  const nuevaCuenta = async (): Promise<string> => (await crearCuenta(su)).id;

  const validar = (token: Buffer) =>
    comoUsuario(app, null, async (c) => (await c.query("SELECT * FROM app_sesion_validar($1)", [hashDe(token)])).rows);

  it("devuelve los datos de autorización de una sesión vigente", async () => {
    const usuario = await nuevaCuenta();
    const token = await crearSesion(usuario);
    expect(await validar(token)).toEqual([
      { usuario_id: usuario, empresa_id: empresa, rol: "empleado", centro_costo_id: centro },
    ]);
  });

  it("no devuelve nada para una sesión caducada", async () => {
    const token = await crearSesion(await nuevaCuenta(), "now() - interval '1 second'");
    expect(await validar(token)).toEqual([]);
  });

  it("no devuelve nada para un token desconocido", async () => {
    expect(await validar(randomBytes(32))).toEqual([]);
  });

  it("revocar elimina la sesión", async () => {
    const token = await crearSesion(await nuevaCuenta());
    expect(await validar(token)).toHaveLength(1);
    await app.query("SELECT app_sesion_revocar($1)", [hashDe(token)]);
    expect(await validar(token)).toEqual([]);
  });

  it("RNF-06 / RP-01: la app no puede leer ni escribir la tabla de sesiones", async () => {
    await expect(comoUsuario(app, null, (c) => c.query("SELECT * FROM sesion"))).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      comoUsuario(app, null, (c) =>
        insertar(c, "sesion", { token_hash: Buffer.alloc(32), usuario_id: randomUUID(), expira_en: "2999-01-01" }, "usuario_id"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  describe("app_estado_acceso (A5)", () => {
    const estado = (usuario: string | null) =>
      comoUsuario(app, usuario, async (c) => (await c.query("SELECT app_estado_acceso() AS e")).rows[0]?.e);

    it("sin identidad → sin_sesion", async () => {
      expect(await estado(null)).toBe("sin_sesion");
    });

    it("cuenta sin perfil → sin_perfil", async () => {
      expect(await estado(randomUUID())).toBe("sin_perfil");
    });

    it("perfil activo → activo", async () => {
      const yo = (await crearPerfil(su, empresa, centro)).id;
      expect(await estado(yo)).toBe("activo");
    });

    it("perfil inactivo → perfil_inactivo", async () => {
      const yo = (await crearPerfil(su, empresa, centro, { activo: false })).id;
      expect(await estado(yo)).toBe("perfil_inactivo");
    });

    it("empresa inactiva → empresa_inactiva", async () => {
      const otra = (await crearEmpresa(su, { activa: false })).id;
      const centroOtra = (await crearCentro(su, otra)).id;
      const yo = (await crearPerfil(su, otra, centroOtra)).id;
      expect(await estado(yo)).toBe("empresa_inactiva");
    });
  });
});
