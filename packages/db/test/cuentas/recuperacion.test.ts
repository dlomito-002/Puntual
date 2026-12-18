import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearCuenta, sufijo } from "../apoyo.js";

const violaCheck = { code: "23514" };
const sinPermiso = { code: "42501" };

const HASH = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA";
const NUEVO_HASH = "$argon2id$v=19$m=19456,t=2,p=1$bnVldmFzYWw$bnVldm9oYXNobnVldm9oYXNo";

const nuevoHashToken = (): Buffer => createHash("sha256").update(randomBytes(32)).digest();

describe("Recuperación de contraseña por correo (A3, RNF-08)", () => {
  let su: pg.Client;
  let app: pg.Client;

  beforeAll(async () => {
    su = await conectar();
    app = await conectarComoApp();
  });

  afterAll(async () => {
    await app.end();
    await su.end();
  });

  const nuevaCuenta = async (): Promise<{ id: string; email: string }> => {
    const email = `recupera-${sufijo()}@ejemplo.test`;
    const { id } = await crearCuenta(su, { email, nombre: "Rita", contrasena_hash: HASH });
    return { id, email };
  };

  const emitir = (email: string, hash: Buffer, vigencia = "1 hour") =>
    comoUsuarioConfirmando(app, null, async (c) => {
      const { rows } = await c.query<{ emitido: boolean }>(
        "SELECT app_recuperacion_emitir($1, $2, $3::interval) AS emitido",
        [email, hash, vigencia],
      );
      return rows[0]?.emitido;
    });

  const consumir = (hash: Buffer, nuevo = NUEVO_HASH) =>
    comoUsuarioConfirmando(app, null, async (c) => {
      const { rows } = await c.query<{ id: string | null; email: string | null }>(
        "SELECT id, email FROM app_recuperacion_consumir($1, $2)",
        [hash, nuevo],
      );
      return rows[0] ?? null;
    });

  const tokens = async (cuenta: string): Promise<number> => {
    const { rows } = await su.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM recuperacion_contrasena WHERE cuenta_id = $1",
      [cuenta],
    );
    return rows[0]?.n ?? 0;
  };

  const sesion = async (cuenta: string): Promise<void> => {
    await su.query("INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES ($1, $2, now() + interval '1 hour')", [
      nuevoHashToken(),
      cuenta,
    ]);
  };

  const cuentaGuardada = async (id: string) => {
    const { rows } = await su.query<{ contrasena_hash: string; verificado: boolean; sesiones: number }>(
      `SELECT contrasena_hash, email_verificado_en IS NOT NULL AS verificado,
              (SELECT count(*)::int FROM sesion WHERE usuario_id = cuenta.id) AS sesiones
         FROM cuenta WHERE id = $1`,
      [id],
    );
    return rows[0];
  };

  it("A3: emitir para una cuenta existente guarda solo el hash del token", async () => {
    const { id, email } = await nuevaCuenta();
    const hash = nuevoHashToken();

    expect(await emitir(email, hash)).toBe(true);
    const { rows } = await su.query<{ token_hash: Buffer }>(
      "SELECT token_hash FROM recuperacion_contrasena WHERE cuenta_id = $1",
      [id],
    );
    expect(rows.map((r) => r.token_hash)).toEqual([hash]);
  });

  it("A3: emitir para un correo inexistente no devuelve nada ni guarda nada", async () => {
    const hash = nuevoHashToken();

    expect(await emitir(`nadie-${sufijo()}@ejemplo.test`, hash)).toBe(false);
    const { rows } = await su.query("SELECT 1 FROM recuperacion_contrasena WHERE token_hash = $1", [hash]);
    expect(rows).toEqual([]);
  });

  it("A3: un enlace nuevo no invalida los anteriores (un tercero no puede anular el de la víctima)", async () => {
    const { email } = await nuevaCuenta();
    const primero = nuevoHashToken();
    await emitir(email, primero);
    await emitir(email, nuevoHashToken());

    expect(await consumir(primero)).not.toBeNull();
  });

  it("A3: conserva como mucho 3 enlaces vivos por cuenta, descartando los más antiguos", async () => {
    const { id, email } = await nuevaCuenta();
    const hashes = Array.from({ length: 4 }, nuevoHashToken);
    for (const hash of hashes) {
      await emitir(email, hash);
    }

    expect(await tokens(id)).toBe(3);
    expect(await consumir(hashes[0] as Buffer)).toBeNull();
    expect(await consumir(hashes[3] as Buffer)).not.toBeNull();
  });

  it("A3: consumir un enlace gasta también los demás de la cuenta", async () => {
    const { id, email } = await nuevaCuenta();
    const [uno, otro] = [nuevoHashToken(), nuevoHashToken()];
    await emitir(email, uno);
    await emitir(email, otro);

    await consumir(uno);

    expect(await tokens(id)).toBe(0);
    expect(await consumir(otro)).toBeNull();
  });

  it.each(["0 seconds", "-1 minute", "25 hours"])("A3: rechaza una vigencia de %s", async (vigencia) => {
    const { email } = await nuevaCuenta();
    await expect(emitir(email, nuevoHashToken(), vigencia)).rejects.toMatchObject(violaCheck);
  });

  it("A3: consumir cambia la contraseña, cierra todas las sesiones y prueba la posesión del correo", async () => {
    const { id, email } = await nuevaCuenta();
    const hash = nuevoHashToken();
    await emitir(email, hash);
    await sesion(id);
    await sesion(id);

    expect(await consumir(hash)).toEqual({ id, email });
    expect(await cuentaGuardada(id)).toEqual({ contrasena_hash: NUEVO_HASH, verificado: true, sesiones: 0 });
    expect(await tokens(id)).toBe(0);
  });

  it("A3: un enlace solo sirve una vez", async () => {
    const { email } = await nuevaCuenta();
    const hash = nuevoHashToken();
    await emitir(email, hash);
    await consumir(hash);

    expect(await consumir(hash, HASH)).toBeNull();
  });

  it("A3: un enlace caducado no sirve y la contraseña no cambia", async () => {
    const { id, email } = await nuevaCuenta();
    const hash = nuevoHashToken();
    await emitir(email, hash);
    await su.query("UPDATE recuperacion_contrasena SET creado_en = now() - interval '2 hours', expira_en = now() - interval '1 second' WHERE token_hash = $1", [
      hash,
    ]);

    expect(await consumir(hash)).toBeNull();
    expect((await cuentaGuardada(id))?.contrasena_hash).toBe(HASH);
  });

  it("A3: emitir borra los enlaces caducados de cualquier cuenta", async () => {
    const otra = await nuevaCuenta();
    await emitir(otra.email, nuevoHashToken());
    await su.query("UPDATE recuperacion_contrasena SET creado_en = now() - interval '2 hours', expira_en = now() - interval '1 second' WHERE cuenta_id = $1", [
      otra.id,
    ]);

    await emitir((await nuevaCuenta()).email, nuevoHashToken());

    expect(await tokens(otra.id)).toBe(0);
  });

  it("RNF-08: consumir con un hash que no es argon2id falla y conserva el enlace", async () => {
    const { id, email } = await nuevaCuenta();
    const hash = nuevoHashToken();
    await emitir(email, hash);

    await expect(consumir(hash, "texto-en-claro")).rejects.toMatchObject(violaCheck);
    expect(await tokens(id)).toBe(1);
  });

  it("RNF-08: la app no lee ni escribe la tabla de enlaces directamente", async () => {
    await expect(
      comoUsuario(app, null, (c) => c.query("SELECT * FROM recuperacion_contrasena")),
    ).rejects.toMatchObject(sinPermiso);
    await expect(
      comoUsuario(app, null, (c) => c.query("DELETE FROM recuperacion_contrasena")),
    ).rejects.toMatchObject(sinPermiso);
  });

  it("RNF-08: PUBLIC no puede ejecutar las funciones de recuperación", async () => {
    const { rows } = await su.query<{ emitir: boolean; consumir: boolean }>(
      `SELECT has_function_privilege('public', 'app_recuperacion_emitir(citext, bytea, interval)', 'EXECUTE') AS emitir,
              has_function_privilege('public', 'app_recuperacion_consumir(bytea, text)', 'EXECUTE') AS consumir`,
    );
    expect(rows[0]).toEqual({ emitir: false, consumir: false });
  });

  it("A3: cambiar el correo de la cuenta anula su verificación y sus enlaces pendientes", async () => {
    const { id, email } = await nuevaCuenta();
    const hash = nuevoHashToken();
    await emitir(email, hash);
    await consumir(hash);
    await emitir(email, nuevoHashToken());

    await su.query("UPDATE cuenta SET email = $1 WHERE id = $2", [`cambiado-${sufijo()}@ejemplo.test`, id]);

    expect((await cuentaGuardada(id))?.verificado).toBe(false);
    expect(await tokens(id)).toBe(0);
  });

  it("borrar la cuenta borra sus enlaces", async () => {
    const { id, email } = await nuevaCuenta();
    await emitir(email, nuevoHashToken());
    await su.query("DELETE FROM cuenta WHERE id = $1", [id]);

    expect(await tokens(id)).toBe(0);
  });
});
