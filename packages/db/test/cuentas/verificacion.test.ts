import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearCuenta, sufijo } from "../apoyo.js";

const sinPermiso = { code: "42501" };
const viola = (constraint: string) => ({ code: "23514", constraint });
const NUEVO = "$argon2id$v=19$m=19456,t=2,p=1$bnVldmFzYWw$bnVldm9oYXNobnVldm9oYXNo";
const nuevoHash = (): Buffer => createHash("sha256").update(randomBytes(32)).digest();

interface Persona {
  id: string;
  email: string;
  sesion: Buffer;
}

describe("Confirmar el correo de la cuenta (A2, A4, RNF-08)", () => {
  let su: pg.Client;
  let app: pg.Client;

  beforeAll(async () => {
    [su, app] = await Promise.all([conectar(), conectarComoApp()]);
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end()]);
  });

  async function persona(datos: Record<string, unknown> = {}): Promise<Persona> {
    const email = `verifica-${sufijo()}@ejemplo.test`;
    const { id } = await crearCuenta(su, { email, ...datos });
    const sesion = nuevoHash();
    await su.query("INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES ($1, $2, now() + interval '1 hour')", [
      sesion,
      id,
    ]);
    return { id, email, sesion };
  }
  const emitir = (quien: Pick<Persona, "id" | "sesion">, hash = nuevoHash()) =>
    comoUsuarioConfirmando(app, quien.id, async (c) => {
      const { rows } = await c.query<{ correo: string | null }>("SELECT app_verificacion_emitir($1, $2) AS correo", [
        hash,
        quien.sesion,
      ]);
      return { hash, correo: rows[0]?.correo ?? null };
    });
  const confirmar = (quien: Pick<Persona, "id" | "sesion">, hash: Buffer) =>
    comoUsuarioConfirmando(app, quien.id, (c) => c.query("SELECT app_verificacion_confirmar($1, $2)", [hash, quien.sesion]));
  const estado = async (id: string) =>
    (
      await su.query(
        `SELECT email_verificado_en IS NOT NULL AS verificado,
                (SELECT count(*)::int FROM verificacion_correo v WHERE v.cuenta_id = c.id) AS enlaces
           FROM cuenta c WHERE id = $1`,
        [id],
      )
    ).rows[0];

  it("RNF-08: el enlace confirma el correo, sirve una vez y gasta los demás", async () => {
    const quien = await persona();
    const { hash, correo } = await emitir(quien);
    const { hash: otro } = await emitir(quien);
    expect(correo).toBe(quien.email);
    expect(await estado(quien.id)).toEqual({ verificado: false, enlaces: 2 });
    await confirmar(quien, hash);
    expect(await estado(quien.id)).toEqual({ verificado: true, enlaces: 0 });
    for (const gastado of [hash, otro]) {
      await expect(confirmar(quien, gastado)).rejects.toMatchObject(viola("verificacion_vigente"));
    }
  });

  it("RNF-08: el enlace de otra cuenta no vale: pulsarlo no valida a quien registró tu correo", async () => {
    const intruso = await persona();
    const victima = await persona();
    const { hash } = await emitir(intruso);
    await expect(confirmar(victima, hash)).rejects.toMatchObject(viola("verificacion_vigente"));
    expect(await estado(intruso.id)).toEqual({ verificado: false, enlaces: 1 });
    expect(await estado(victima.id)).toMatchObject({ verificado: false });
  });

  it("RNF-08: emitir y confirmar exigen una sesión viva y propia", async () => {
    const quien = await persona();
    const otra = await persona();
    const { hash } = await emitir(quien);
    for (const mala of [{ id: quien.id, sesion: otra.sesion }, { id: quien.id, sesion: nuevoHash() }]) {
      await expect(emitir(mala)).rejects.toMatchObject(viola("verificacion_sesion_vigente"));
      await expect(confirmar(mala, hash)).rejects.toMatchObject(viola("verificacion_sesion_vigente"));
    }
  });

  it("RNF-08: un enlace caducado no vale", async () => {
    const quien = await persona();
    const { hash } = await emitir(quien);
    await su.query(
      "UPDATE verificacion_correo SET creado_en = now() - interval '2 days', expira_en = now() - interval '1 second' WHERE token_hash = $1",
      [hash],
    );
    await expect(confirmar(quien, hash)).rejects.toMatchObject(viola("verificacion_vigente"));
    expect(await estado(quien.id)).toMatchObject({ verificado: false });
    // Y se borra en la siguiente emisión, aunque sea de otra cuenta.
    await emitir(await persona());
    expect(await estado(quien.id)).toMatchObject({ enlaces: 0 });
  });

  it("RNF-08: dura 24 horas y se conservan los 3 más recientes", async () => {
    const quien = await persona();
    const { hash: primero } = await emitir(quien);
    const { rows } = await su.query<{ horas: number }>(
      "SELECT (extract(epoch FROM expira_en - creado_en) / 3600)::int AS horas FROM verificacion_correo WHERE token_hash = $1",
      [primero],
    );
    expect(rows).toEqual([{ horas: 24 }]);
    await emitir(quien);
    await emitir(quien);
    await emitir(quien);
    expect(await estado(quien.id)).toMatchObject({ enlaces: 3 });
    await expect(confirmar(quien, primero)).rejects.toMatchObject(viola("verificacion_vigente"));
  });

  it("A2: con el correo ya confirmado no emite nada", async () => {
    const quien = await persona({ email_verificado_en: new Date() });
    expect((await emitir(quien)).correo).toBeNull();
    expect(await estado(quien.id)).toEqual({ verificado: true, enlaces: 0 });
  });

  it("RNF-08: cambiar el correo o recuperar la cuenta anula los enlaces pendientes", async () => {
    const cambia = await persona();
    await emitir(cambia);
    await su.query("UPDATE cuenta SET email = $2 WHERE id = $1", [cambia.id, `nuevo-${sufijo()}@ejemplo.test`]);
    expect(await estado(cambia.id)).toEqual({ verificado: false, enlaces: 0 });

    const recupera = await persona();
    await emitir(recupera);
    const enlace = nuevoHash();
    await comoUsuarioConfirmando(app, null, (c) =>
      c.query("SELECT app_recuperacion_emitir($1, $2, interval '1 hour')", [recupera.email, enlace]),
    );
    await comoUsuarioConfirmando(app, null, (c) => c.query("SELECT * FROM app_recuperacion_consumir($1, $2)", [enlace, NUEVO]));
    expect(await estado(recupera.id)).toEqual({ verificado: true, enlaces: 0 });
  });

  it("A4: cada persona ve solo su correo y si está confirmado", async () => {
    const quien = await persona();
    const mio = (id: string | null) =>
      comoUsuario(app, id, async (c) => (await c.query("SELECT email, verificado FROM app_mi_correo()")).rows);
    expect(await mio(quien.id)).toEqual([{ email: quien.email, verificado: false }]);
    expect(await mio(null)).toEqual([]);
  });

  it("RP-01: la app no toca la tabla y PUBLIC no ejecuta sus funciones", async () => {
    await expect(comoUsuario(app, null, (c) => c.query("SELECT * FROM verificacion_correo"))).rejects.toMatchObject(sinPermiso);
    const { rows } = await su.query<{ p: boolean }>(
      `SELECT has_function_privilege('public', oid, 'EXECUTE') AS p FROM pg_proc
        WHERE proname IN ('app_verificacion_emitir', 'app_verificacion_confirmar', 'app_mi_correo', 'cuenta_en_curso_bloquear', 'cuenta_descartar_verificaciones')`,
    );
    expect(rows).toEqual(Array.from({ length: 5 }, () => ({ p: false })));
  });
});
