import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  comoUsuario,
  comoUsuarioConfirmando,
  conectar,
  conectarComoApp,
  crearCentro,
  crearCuenta,
  crearEmpresa,
  crearPerfil,
  insertar,
  sufijo,
} from "../apoyo.js";

const violaCheck = { code: "23514" };
const violaUnico = { code: "23505" };
const violaFk = { code: "23503" };
const sinPermiso = { code: "42501" };

/** Un hash argon2id con forma válida (la base de datos no verifica contraseñas). */
const HASH = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA";
const OTRO_HASH = "$argon2id$v=19$m=19456,t=2,p=1$b3Ryb3NhbA$b3Ryb2hhc2hvdHJvaGFzaA";

const hashDe = (token: Buffer): Buffer => createHash("sha256").update(token).digest();
const nuevoEmail = (): string => `cuenta-${sufijo()}@ejemplo.test`;

describe("Cuentas de acceso (A1, A2, A3, RNF-08)", () => {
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

  const comoApp = <T>(usuario: string | null, fn: (c: pg.Client) => Promise<T>) => comoUsuario(app, usuario, fn);
  const comoAppConfirmando = <T>(usuario: string | null, fn: (c: pg.Client) => Promise<T>) =>
    comoUsuarioConfirmando(app, usuario, fn);

  const crearPorApp = (email: string, nombre = "Ana", hash: string | null = HASH) =>
    comoAppConfirmando(null, async (c) => {
      const { rows } = await c.query<{ id: string }>("SELECT app_cuenta_crear($1, $2, $3) AS id", [email, nombre, hash]);
      return rows[0]?.id ?? "";
    });

  const credenciales = (email: string) =>
    comoApp(null, async (c) => (await c.query("SELECT * FROM app_cuenta_credenciales($1)", [email])).rows);

  async function sesiones(usuario: string): Promise<number> {
    const { rows } = await su.query<{ n: number }>("SELECT count(*)::int AS n FROM sesion WHERE usuario_id = $1", [
      usuario,
    ]);
    return rows[0]?.n ?? 0;
  }

  describe("Tabla cuenta", () => {
    it("RNF-06 / RP-01: la app no puede leer ni escribir la tabla", async () => {
      await expect(comoApp(null, (c) => c.query("SELECT * FROM cuenta"))).rejects.toMatchObject(sinPermiso);
      await expect(
        comoApp(null, (c) => insertar(c, "cuenta", { email: nuevoEmail(), nombre: "X" })),
      ).rejects.toMatchObject(sinPermiso);
    });

    it("el correo es único (y solo se guarda normalizado, así que no hay variantes de mayúsculas)", async () => {
      const email = nuevoEmail();
      await crearCuenta(su, { email });
      await expect(crearCuenta(su, { email })).rejects.toMatchObject(violaUnico);
    });

    it.each(["ana\n@ejemplo.test", "  ", "Ana@Ejemplo.test "])("rechaza un correo sin normalizar: %j", async (email) => {
      await expect(crearCuenta(su, { email })).rejects.toMatchObject(violaCheck);
    });

    it.each(["", "x".repeat(161)])("rechaza un nombre de longitud inválida", async (nombre) => {
      await expect(crearCuenta(su, { nombre })).rejects.toMatchObject(violaCheck);
    });

    it("RNF-08: nunca guarda una contraseña que no sea un hash argon2id", async () => {
      await expect(crearCuenta(su, { contrasena_hash: "contraseña-en-claro" })).rejects.toMatchObject(violaCheck);
      await expect(crearCuenta(su, { contrasena_hash: HASH })).resolves.toBeTruthy();
    });

    it("una cuenta sin contraseña es válida (acceso solo con Google)", async () => {
      await expect(crearCuenta(su, { contrasena_hash: null })).resolves.toBeTruthy();
    });

    it("un perfil exige una cuenta con su mismo id", async () => {
      await expect(
        insertar(su, "perfil", {
          id: "00000000-0000-0000-0000-000000000001",
          empresa_id: empresa,
          centro_costo_id: centro,
          rol: "empleado",
          email: nuevoEmail(),
          nombre_completo: "Sin cuenta",
        }),
      ).rejects.toMatchObject(violaFk);
    });

    it("una cuenta con perfil no se puede borrar (RN-09)", async () => {
      const perfil = (await crearPerfil(su, empresa, centro)).id;
      await expect(su.query("DELETE FROM cuenta WHERE id = $1", [perfil])).rejects.toMatchObject(violaFk);
    });
  });

  describe("app_cuenta_crear y app_cuenta_credenciales (A2, A1)", () => {
    it("A2: crea la cuenta sin perfil y devuelve su id", async () => {
      const email = nuevoEmail();
      const id = await crearPorApp(email, "Ana Pérez");
      const { rows } = await su.query("SELECT email, nombre, contrasena_hash FROM cuenta WHERE id = $1", [id]);
      expect(rows[0]).toEqual({ email, nombre: "Ana Pérez", contrasena_hash: HASH });
      const perfiles = await su.query("SELECT 1 FROM perfil WHERE id = $1", [id]);
      expect(perfiles.rowCount).toBe(0);
    });

    it("A2: un correo repetido se rechaza", async () => {
      const email = nuevoEmail();
      await crearPorApp(email);
      await expect(crearPorApp(email)).rejects.toMatchObject(violaUnico);
    });

    it("A1: devuelve id y hash por correo, sin distinguir mayúsculas", async () => {
      const email = nuevoEmail();
      const id = await crearPorApp(email);
      expect(await credenciales(email.toUpperCase())).toEqual([{ id, contrasena_hash: HASH }]);
    });

    it("A1: un correo desconocido no devuelve nada", async () => {
      expect(await credenciales(nuevoEmail())).toEqual([]);
    });
  });

  describe("app_sesion_crear", () => {
    /** `verificado`: el hash de contraseña que la API acaba de comprobar (null si la cuenta no tiene). */
    const crearSesion = (token: Buffer, usuario: string, vigencia = "1 hour", verificado: string | null = null) =>
      comoAppConfirmando(null, (c) =>
        c.query("SELECT app_sesion_crear($1, $2, $3::interval, $4) AS expira", [hashDe(token), usuario, vigencia, verificado]),
      );
    const validar = async (token: Buffer) =>
      comoApp(null, async (c) => (await c.query("SELECT * FROM app_sesion_validar($1)", [hashDe(token)])).rows);

    it("RP-03: guarda los datos de autorización del perfil vigente", async () => {
      const perfil = (await crearPerfil(su, empresa, centro, { rol: "admin" })).id;
      const token = randomBytes(32);
      await crearSesion(token, perfil);
      expect(await validar(token)).toEqual([
        { usuario_id: perfil, empresa_id: empresa, rol: "admin", centro_costo_id: centro },
      ]);
    });

    it("A5: una cuenta sin perfil obtiene una sesión sin datos de autorización", async () => {
      const cuenta = (await crearCuenta(su)).id;
      const token = randomBytes(32);
      await crearSesion(token, cuenta);
      expect(await validar(token)).toEqual([
        { usuario_id: cuenta, empresa_id: null, rol: null, centro_costo_id: null },
      ]);
    });

    it("devuelve la fecha de caducidad según la vigencia", async () => {
      const cuenta = (await crearCuenta(su)).id;
      const { rows } = await crearSesion(randomBytes(32), cuenta, "2 hours");
      const expira = new Date(rows[0].expira as string).getTime();
      expect(Math.abs(expira - Date.now() - 2 * 3600_000)).toBeLessThan(60_000);
    });

    it.each(["0 seconds", "-1 hour", "91 days"])("rechaza una vigencia fuera de rango: %s", async (vigencia) => {
      const cuenta = (await crearCuenta(su)).id;
      await expect(crearSesion(randomBytes(32), cuenta, vigencia)).rejects.toMatchObject(violaCheck);
    });

    it("rechaza una cuenta inexistente", async () => {
      await expect(
        crearSesion(randomBytes(32), "00000000-0000-0000-0000-000000000002"),
      ).rejects.toMatchObject({ ...violaCheck, constraint: "sesion_credencial_vigente" });
    });

    it("A3: no crea la sesión si la contraseña cambió después de verificarla (carrera con un restablecimiento)", async () => {
      const cuenta = (await crearCuenta(su, { contrasena_hash: OTRO_HASH })).id;
      await expect(crearSesion(randomBytes(32), cuenta, "1 hour", HASH)).rejects.toMatchObject({
        ...violaCheck,
        constraint: "sesion_credencial_vigente",
      });
      expect(await sesiones(cuenta)).toBe(0);
    });

    it("A3: si la contraseña cambia mientras se crea la sesión, espera al cambio y no crea la sesión", async () => {
      const cuenta = (await crearCuenta(su, { contrasena_hash: HASH })).id;
      await su.query("BEGIN");
      await su.query("UPDATE cuenta SET contrasena_hash = $1 WHERE id = $2", [OTRO_HASH, cuenta]);
      const creando = crearSesion(randomBytes(32), cuenta, "1 hour", HASH);
      const resultado = creando.then(
        () => "creada",
        (error: unknown) => error,
      );
      // Da tiempo a que la otra conexión quede esperando el bloqueo de la fila.
      await new Promise((resolver) => setTimeout(resolver, 200));
      await su.query("COMMIT");

      expect(await resultado).toMatchObject({ ...violaCheck, constraint: "sesion_credencial_vigente" });
      expect(await sesiones(cuenta)).toBe(0);
    });

    it("A3: crea la sesión con el hash vigente", async () => {
      const cuenta = (await crearCuenta(su, { contrasena_hash: HASH })).id;
      await crearSesion(randomBytes(32), cuenta, "1 hour", HASH);
      expect(await sesiones(cuenta)).toBe(1);
    });

    it("limpia las sesiones caducadas de la misma cuenta", async () => {
      const cuenta = (await crearCuenta(su)).id;
      await su.query(
        `INSERT INTO sesion (token_hash, usuario_id, creado_en, expira_en)
         VALUES ($1, $2, now() - interval '2 hours', now() - interval '1 hour')`,
        [hashDe(randomBytes(32)), cuenta],
      );
      await crearSesion(randomBytes(32), cuenta);
      expect(await sesiones(cuenta)).toBe(1);
    });

    it("M3: conserva como máximo 10 sesiones por cuenta, borrando las más antiguas", async () => {
      const cuenta = (await crearCuenta(su)).id;
      const tokens = Array.from({ length: 12 }, () => randomBytes(32));
      for (const token of tokens) {
        await crearSesion(token, cuenta);
      }
      expect(await sesiones(cuenta)).toBe(10);
      expect(await validar(tokens[0] as Buffer)).toEqual([]);
      expect(await validar(tokens[1] as Buffer)).toEqual([]);
      expect(await validar(tokens[11] as Buffer)).toHaveLength(1);
    });

    it("borrar una cuenta borra sus sesiones", async () => {
      const cuenta = (await crearCuenta(su)).id;
      await crearSesion(randomBytes(32), cuenta);
      await su.query("DELETE FROM cuenta WHERE id = $1", [cuenta]);
      expect(await sesiones(cuenta)).toBe(0);
    });
  });

  describe("Cambio de contraseña de la propia cuenta (A3)", () => {
    const miHash = (usuario: string | null) =>
      comoApp(usuario, async (c) => (await c.query("SELECT app_mi_contrasena_hash() AS h")).rows[0]?.h);
    const cambiar = (usuario: string | null, nuevo: string, conservar: Buffer) =>
      comoApp(usuario, (c) => c.query("SELECT app_cambiar_mi_contrasena($1, $2, $3)", [nuevo, hashDe(conservar), HASH]));

    it("A3: lee el hash solo de la cuenta en curso", async () => {
      const cuenta = (await crearCuenta(su, { contrasena_hash: HASH })).id;
      expect(await miHash(cuenta)).toBe(HASH);
      expect(await miHash(null)).toBeNull();
    });

    it("A3: cambia la contraseña y cierra las demás sesiones, conservando la actual", async () => {
      const cuenta = (await crearCuenta(su, { contrasena_hash: HASH })).id;
      const actual = randomBytes(32);
      const otra = randomBytes(32);
      for (const token of [actual, otra]) {
        await comoAppConfirmando(null, (c) =>
          c.query("SELECT app_sesion_crear($1, $2, '1 hour', $3)", [hashDe(token), cuenta, HASH]),
        );
      }

      await comoAppConfirmando(cuenta, (c) =>
        c.query("SELECT app_cambiar_mi_contrasena($1, $2, $3)", [OTRO_HASH, hashDe(actual), HASH]),
      );

      const { rows } = await su.query("SELECT contrasena_hash FROM cuenta WHERE id = $1", [cuenta]);
      expect(rows[0]?.contrasena_hash).toBe(OTRO_HASH);
      const vivas = await su.query("SELECT token_hash FROM sesion WHERE usuario_id = $1", [cuenta]);
      expect(vivas.rows.map((r: { token_hash: Buffer }) => r.token_hash)).toEqual([hashDe(actual)]);
    });

    it("A3: no cambia la contraseña si la sesión ya se cerró o la verificada ya no es la vigente", async () => {
      const cuenta = (await crearCuenta(su, { contrasena_hash: HASH })).id;
      const vencida = { ...violaCheck, constraint: "sesion_credencial_vigente" };
      await expect(cambiar(cuenta, OTRO_HASH, randomBytes(32))).rejects.toMatchObject(vencida);

      const token = randomBytes(32);
      await comoAppConfirmando(null, (c) =>
        c.query("SELECT app_sesion_crear($1, $2, '1 hour', $3)", [hashDe(token), cuenta, HASH]),
      );
      await su.query("UPDATE cuenta SET contrasena_hash = $1 WHERE id = $2", [OTRO_HASH, cuenta]);
      await expect(cambiar(cuenta, HASH, token)).rejects.toMatchObject(vencida);
    });

    it("A3: sin identidad no se puede cambiar ninguna contraseña", async () => {
      await expect(cambiar(null, OTRO_HASH, randomBytes(32))).rejects.toMatchObject(violaCheck);
    });

    it("RNF-08: el nuevo hash debe ser argon2id", async () => {
      const cuenta = (await crearCuenta(su, { contrasena_hash: HASH })).id;
      await expect(cambiar(cuenta, "en-claro", randomBytes(32))).rejects.toMatchObject(violaCheck);
    });
  });
});
