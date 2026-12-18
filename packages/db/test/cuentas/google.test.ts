import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearCuenta, sufijo } from "../apoyo.js";

const sinPermiso = { code: "42501" };
const violaCheck = { code: "23514" };
const HASH = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA";
const OTRO_HASH = "$argon2id$v=19$m=19456,t=2,p=1$b3Ryb3NhbA$b3Ryb2hhc2hvdHJvaGFzaA";

const sha = (valor: Buffer): Buffer => createHash("sha256").update(valor).digest();
const nuevoHash = (): Buffer => sha(randomBytes(32));
const nuevoSujeto = (): string => `sub-${sufijo()}`;
const nuevoEmail = (): string => `google-${sufijo()}@ejemplo.test`;

interface Entrada {
  usuario_id: string | null;
  hash_vigente: string | null;
  resultado: string;
}

describe("Acceso con Google (A1, RNF-08)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp()]);
  });

  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  const entrar = (sujeto: string, email: string, autoritativo = true, cliente = app) =>
    comoUsuarioConfirmando(cliente, null, async (c) => {
      const { rows } = await c.query<Entrada>("SELECT * FROM app_google_entrar($1, $2, 'Gina', $3)", [
        sujeto,
        email,
        autoritativo,
      ]);
      return rows[0] as Entrada;
    });

  const abrirSesion = (cuenta: string) =>
    su.query("INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES ($1, $2, now() + interval '1 hour')", [
      nuevoHash(),
      cuenta,
    ]);

  const emitirEnlace = async (email: string): Promise<Buffer> => {
    const hash = nuevoHash();
    await comoUsuarioConfirmando(app, null, (c) =>
      c.query("SELECT app_recuperacion_emitir($1, $2, '1 hour')", [email, hash]),
    );
    return hash;
  };

  const consumirEnlace = (hash: Buffer) =>
    comoUsuarioConfirmando(app, null, async (c) => {
      const { rows } = await c.query("SELECT * FROM app_recuperacion_consumir($1, $2)", [hash, OTRO_HASH]);
      return rows.length;
    });

  async function estado(cuenta: string) {
    const { rows } = await su.query(
      `SELECT contrasena_hash AS hash, email_verificado_en IS NOT NULL AS verificado,
              (SELECT count(*)::int FROM sesion s WHERE s.usuario_id = c.id) AS sesiones,
              (SELECT count(*)::int FROM recuperacion_contrasena r WHERE r.cuenta_id = c.id) AS enlaces,
              (SELECT g.sujeto FROM identidad_google g WHERE g.cuenta_id = c.id) AS sujeto
         FROM cuenta c WHERE c.id = $1`,
      [cuenta],
    );
    return rows[0];
  }

  describe("Identificar la cuenta", () => {
    it("A2: un correo nuevo crea una cuenta sin contraseña ni perfil, con el correo verificado", async () => {
      const sujeto = nuevoSujeto();
      const r = await entrar(sujeto, nuevoEmail());
      expect(r).toMatchObject({ resultado: "creada", hash_vigente: null });
      expect(await estado(r.usuario_id ?? "")).toEqual({ hash: null, verificado: true, sesiones: 0, enlaces: 0, sujeto });
      const perfiles = await su.query("SELECT 1 FROM perfil WHERE id = $1", [r.usuario_id]);
      expect(perfiles.rows).toEqual([]);
    });

    it("A1: la segunda vez entra en la misma cuenta por su identificador, aunque cambie el correo en Google", async () => {
      const sujeto = nuevoSujeto();
      const primera = await entrar(sujeto, nuevoEmail());
      const segunda = await entrar(sujeto, nuevoEmail(), false);
      expect(segunda).toMatchObject({ usuario_id: primera.usuario_id, resultado: "existente" });
    });

    it("RNF-08: si Google no es la autoridad del correo, crea la cuenta sin darlo por verificado", async () => {
      const r = await entrar(nuevoSujeto(), nuevoEmail(), false);
      expect(r.resultado).toBe("creada");
      expect((await estado(r.usuario_id ?? ""))?.verificado).toBe(false);
    });

    it("RNF-08: si Google no es la autoridad del correo, no enlaza una cuenta existente", async () => {
      const email = nuevoEmail();
      const { id } = await crearCuenta(su, { email, contrasena_hash: HASH });
      expect(await entrar(nuevoSujeto(), email, false)).toEqual({
        usuario_id: null,
        hash_vigente: null,
        resultado: "no_vinculable",
      });
      expect(await estado(id)).toMatchObject({ sujeto: null, hash: HASH });
    });

    it("RNF-08: enlaza una cuenta verificada conservando su contraseña y sus sesiones", async () => {
      const email = nuevoEmail();
      const { id } = await crearCuenta(su, { email, contrasena_hash: HASH, email_verificado_en: new Date() });
      await abrirSesion(id);
      const sujeto = nuevoSujeto();
      expect(await entrar(sujeto, email)).toEqual({ usuario_id: id, hash_vigente: HASH, resultado: "vinculada" });
      expect(await estado(id)).toMatchObject({ hash: HASH, sesiones: 1, sujeto });
    });

    it("RNF-08: al enlazar una cuenta sin verificar expulsa a quien registró antes el correo", async () => {
      const email = nuevoEmail();
      const { id } = await crearCuenta(su, { email, contrasena_hash: HASH });
      await abrirSesion(id);
      await emitirEnlace(email);
      const sujeto = nuevoSujeto();
      expect(await entrar(sujeto, email)).toEqual({ usuario_id: id, hash_vigente: null, resultado: "recuperada" });
      expect(await estado(id)).toEqual({ hash: null, verificado: true, sesiones: 0, enlaces: 0, sujeto });
    });

    it("RNF-08: la autoridad del correo desplaza a otra identidad de Google sin verificar", async () => {
      const email = nuevoEmail();
      const intruso = nuevoSujeto();
      const { usuario_id } = await entrar(intruso, email, false);
      const sujeto = nuevoSujeto();
      expect(await entrar(sujeto, email)).toMatchObject({ usuario_id, resultado: "recuperada" });
      expect((await estado(usuario_id ?? ""))?.sujeto).toBe(sujeto);
      expect((await entrar(intruso, email, false)).resultado).toBe("no_vinculable");
    });

    it("RNF-08: una cuenta verificada con otra identidad de Google no se enlaza (correo reasignado)", async () => {
      const email = nuevoEmail();
      const sujeto = nuevoSujeto();
      const { usuario_id } = await entrar(sujeto, email);
      expect((await entrar(nuevoSujeto(), email)).resultado).toBe("no_vinculable");
      expect((await estado(usuario_id ?? ""))?.sujeto).toBe(sujeto);
    });

    it("A1: dos entradas simultáneas de la misma persona acaban en una sola cuenta", async () => {
      const sujeto = nuevoSujeto();
      const email = nuevoEmail();
      await otra.query("BEGIN");
      const { rows } = await otra.query<Entrada>("SELECT * FROM app_google_entrar($1, $2, 'Gina', true)", [sujeto, email]);
      const segunda = entrar(sujeto, email);
      // Da tiempo a que la segunda entrada quede esperando a la primera.
      await new Promise((resolver) => setTimeout(resolver, 200));
      await otra.query("COMMIT");
      expect(rows[0]?.resultado).toBe("creada");
      expect(await segunda).toMatchObject({ usuario_id: rows[0]?.usuario_id, resultado: "existente" });
    });
  });

  it("RNF-08: al recuperar la cuenta sustituye el nombre que puso quien la registró", async () => {
    const email = nuevoEmail();
    const { id } = await crearCuenta(su, { email, nombre: "Intruso", contrasena_hash: HASH });
    await entrar(nuevoSujeto(), email);
    const { rows } = await su.query("SELECT nombre FROM cuenta WHERE id = $1", [id]);
    expect(rows[0]).toEqual({ nombre: "Gina" });
  });

  it("A3: un cambio de contraseña en curso no sobrevive a que la persona dueña recupere la cuenta", async () => {
    const email = nuevoEmail();
    const { id } = await crearCuenta(su, { email, contrasena_hash: HASH });
    const sesion = nuevoHash();
    await su.query("INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES ($1, $2, now() + interval '1 hour')", [
      sesion,
      id,
    ]);
    await otra.query("BEGIN");
    await otra.query("SELECT * FROM app_google_entrar($1, $2, 'Gina', true)", [nuevoSujeto(), email]);
    const cambio = comoUsuarioConfirmando(app, id, (c) =>
      c.query("SELECT app_cambiar_mi_contrasena($1, $2, $3)", [OTRO_HASH, sesion, HASH]),
    ).then(
      () => "cambiada",
      (error: unknown) => error,
    );
    await new Promise((resolver) => setTimeout(resolver, 200));
    await otra.query("COMMIT");
    expect(await cambio).toMatchObject({ ...violaCheck, constraint: "sesion_credencial_vigente" });
    expect((await estado(id))?.hash).toBeNull();
  });

  describe("Restablecer la contraseña (A3)", () => {
    it("RNF-08: quita la identidad de Google de una cuenta sin verificar", async () => {
      const email = nuevoEmail();
      const { usuario_id } = await entrar(nuevoSujeto(), email, false);
      expect(await consumirEnlace(await emitirEnlace(email))).toBe(1);
      expect(await estado(usuario_id ?? "")).toMatchObject({ sujeto: null, verificado: true, hash: OTRO_HASH });
    });

    it("A3: conserva la identidad de Google de una cuenta verificada", async () => {
      const email = nuevoEmail();
      const sujeto = nuevoSujeto();
      const { usuario_id } = await entrar(sujeto, email);
      await consumirEnlace(await emitirEnlace(email));
      expect((await estado(usuario_id ?? ""))?.sujeto).toBe(sujeto);
    });
  });

  describe("Código de un solo uso para la app móvil (PKCE)", () => {
    const cuentaNueva = async () => (await crearCuenta(su, { contrasena_hash: HASH })).id;
    const crearCodigo = (hash: Buffer, cuenta: string, reto: Buffer) =>
      comoUsuarioConfirmando(app, null, (c) => c.query("SELECT app_codigo_acceso_crear($1, $2, $3)", [hash, cuenta, reto]));
    const canjear = (hash: Buffer, reto: Buffer, cliente = app) =>
      comoUsuarioConfirmando(cliente, null, async (c) => {
        const { rows } = await c.query("SELECT * FROM app_codigo_acceso_canjear($1, $2)", [hash, reto]);
        return rows[0] ?? null;
      });

    it("RNF-08: se canjea una sola vez", async () => {
      const cuenta = await cuentaNueva();
      const [hash, reto] = [nuevoHash(), nuevoHash()];
      await crearCodigo(hash, cuenta, reto);
      expect(await canjear(hash, reto)).toEqual({ usuario_id: cuenta, hash_vigente: HASH });
      expect(await canjear(hash, reto)).toBeNull();
    });

    it("RNF-08: dos canjes simultáneos: solo uno lo consigue", async () => {
      const [hash, reto] = [nuevoHash(), nuevoHash()];
      await crearCodigo(hash, await cuentaNueva(), reto);
      const canjes = await Promise.all([canjear(hash, reto), canjear(hash, reto, otra)]);
      expect(canjes.filter((c) => c !== null)).toHaveLength(1);
    });

    it("RNF-08: un verificador equivocado no vale y gasta el código", async () => {
      const [hash, reto] = [nuevoHash(), nuevoHash()];
      await crearCodigo(hash, await cuentaNueva(), reto);
      expect(await canjear(hash, nuevoHash())).toBeNull();
      expect(await canjear(hash, reto)).toBeNull();
    });

    it("RNF-08: caduca a los 2 minutos", async () => {
      const [hash, reto] = [nuevoHash(), nuevoHash()];
      await crearCodigo(hash, await cuentaNueva(), reto);
      const { rows } = await su.query(
        "SELECT extract(epoch FROM expira_en - creado_en)::int AS s FROM codigo_acceso WHERE codigo_hash = $1",
        [hash],
      );
      expect(rows[0]).toEqual({ s: 120 });
      await su.query(
        "UPDATE codigo_acceso SET creado_en = now() - interval '1 hour', expira_en = now() - interval '1 second' WHERE codigo_hash = $1",
        [hash],
      );
      expect(await canjear(hash, reto)).toBeNull();
    });

    it("A3: cambiar la contraseña anula los códigos pendientes", async () => {
      const cuenta = await cuentaNueva();
      const [hash, reto] = [nuevoHash(), nuevoHash()];
      await crearCodigo(hash, cuenta, reto);
      await su.query("UPDATE cuenta SET contrasena_hash = $1 WHERE id = $2", [OTRO_HASH, cuenta]);
      expect(await canjear(hash, reto)).toBeNull();
    });

    it("RNF-08: recuperar la cuenta con Google anula los códigos de quien la tenía sin verificar", async () => {
      const email = nuevoEmail();
      const { usuario_id } = await entrar(nuevoSujeto(), email, false);
      const [hash, reto] = [nuevoHash(), nuevoHash()];
      await crearCodigo(hash, usuario_id ?? "", reto);
      await entrar(nuevoSujeto(), email);
      expect(await canjear(hash, reto)).toBeNull();
    });

    it("RNF-08: el reto debe medir 32 bytes", async () => {
      await expect(crearCodigo(nuevoHash(), await cuentaNueva(), randomBytes(16))).rejects.toMatchObject(violaCheck);
    });
  });

  it.each(["identidad_google", "codigo_acceso"])("RNF-08: la app no accede directamente a %s", async (tabla) => {
    await expect(comoUsuario(app, null, (c) => c.query(`SELECT * FROM ${tabla}`))).rejects.toMatchObject(sinPermiso);
  });

  it("RNF-08: PUBLIC no puede ejecutar las funciones de acceso con Google", async () => {
    const { rows } = await su.query<{ p: boolean }>(
      `SELECT has_function_privilege('public', f, 'EXECUTE') AS p
         FROM unnest(ARRAY['app_google_entrar(text, citext, text, boolean)', 'app_codigo_acceso_crear(bytea, uuid, bytea)',
                           'app_codigo_acceso_canjear(bytea, bytea)', 'app_recuperacion_consumir(bytea, text)',
                           'cuenta_anular_codigos()']) f`,
    );
    expect(rows.map((r) => r.p)).toEqual([false, false, false, false, false]);
  });
});
