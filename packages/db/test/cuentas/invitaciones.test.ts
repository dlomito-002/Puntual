import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearCuenta, sufijo } from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const sinPermiso = { code: "42501" };
const viola = (constraint: string) => ({ code: "23514", constraint });
const HASH = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA";
const NUEVO = "$argon2id$v=19$m=19456,t=2,p=1$bnVldmFzYWw$bnVldm9oYXNobnVldm9oYXNo";
const nuevoHash = (): Buffer => createHash("sha256").update(randomBytes(32)).digest();
const nuevoEmail = (): string => `invita-${sufijo()}@ejemplo.test`;

describe("Invitaciones (C3, RN-07)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp()]);
  });
  // Escenario propio por prueba: varias dan de baja a admins o empresas.
  beforeEach(async () => {
    e = await crearEscenario(su);
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  interface Datos {
    email: string;
    centro: string;
    rol?: string;
    hash?: Buffer;
  }
  const invitar = (admin: string | null, { email, centro, rol = "empleado", hash = nuevoHash() }: Datos) =>
    comoUsuarioConfirmando(app, admin, async (c) => {
      const { rows } = await c.query<{ id: string; expira: Date; empresa: string }>(
        "SELECT * FROM app_invitacion_crear($1, 'Iván', $2, $3, $4)",
        [email, rol, centro, hash],
      );
      return rows[0] as { id: string; expira: Date; empresa: string };
    });
  const aceptar = (hash: Buffer, contrasena: string | null = NUEVO, cliente = app) =>
    comoUsuarioConfirmando(cliente, null, async (c) => {
      const { rows } = await c.query<{ usuario_id: string; hash_vigente: string | null; cuenta_previa: boolean }>(
        "SELECT usuario_id, hash_vigente, cuenta_previa FROM app_invitacion_aceptar($1, $2)",
        [hash, contrasena],
      );
      return rows[0] as { usuario_id: string; hash_vigente: string | null; cuenta_previa: boolean };
    });
  const consultar = (hash: Buffer) =>
    comoUsuario(app, null, async (c) => (await c.query("SELECT * FROM app_invitacion_consultar($1)", [hash])).rows);

  /** Invitación de adminNorte a su subárbol, lista para aceptar. */
  async function invitada(cambios: Partial<Datos> = {}) {
    const email = cambios.email ?? nuevoEmail();
    const hash = nuevoHash();
    const { id } = await invitar(e.a.perfiles.adminNorte, { centro: e.a.centros.norte1, ...cambios, email, hash });
    return { id, email, hash };
  }
  const cuentaDe = async (email: string) =>
    (
      await su.query(
        `SELECT c.id, c.nombre, c.contrasena_hash AS hash, c.email_verificado_en IS NOT NULL AS verificado,
                (SELECT count(*)::int FROM sesion s WHERE s.usuario_id = c.id) AS sesiones,
                EXISTS (SELECT 1 FROM identidad_google g WHERE g.cuenta_id = c.id) AS google
           FROM cuenta c WHERE c.email = $1`,
        [email],
      )
    ).rows[0];
  const abrirSesion = (cuenta: string) =>
    su.query("INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES ($1, $2, now() + interval '1 hour')", [
      nuevoHash(),
      cuenta,
    ]);

  describe("Invitar", () => {
    it("C3: un admin invita a su centro o a uno de su subárbol, con cualquiera de los dos roles", async () => {
      const { adminNorte } = e.a.perfiles;
      for (const [centro, rol] of [
        [e.a.centros.norte, "admin"],
        [e.a.centros.norte1, "empleado"],
      ] as const) {
        const email = nuevoEmail();
        const { id, expira } = await invitar(adminNorte, { email, centro, rol });
        const { rows } = await su.query(
          "SELECT empresa_id, centro_costo_id, rol, email, nombre, invitado_por FROM invitacion WHERE id = $1",
          [id],
        );
        expect(rows).toEqual([
          { empresa_id: e.a.empresa, centro_costo_id: centro, rol, email, nombre: "Iván", invitado_por: adminNorte },
        ]);
        expect(Math.round((expira.getTime() - Date.now()) / 86_400_000)).toBe(3);
      }
    });

    it("C3: invitar no crea ninguna cuenta", async () => {
      const { email } = await invitada();
      expect(await cuentaDe(email)).toBeUndefined();
    });

    it("C3: rechaza un centro fuera de su subárbol, de otra empresa o inexistente", async () => {
      for (const centro of [e.a.centros.sur, e.a.centros.raiz, e.b.raiz, "00000000-0000-0000-0000-000000000009"]) {
        await expect(invitar(e.a.perfiles.adminNorte, { email: nuevoEmail(), centro })).rejects.toMatchObject(
          viola("invitacion_centro_en_alcance"),
        );
      }
    });

    it("RN-07: un empleado o alguien sin identidad no puede invitar", async () => {
      for (const quien of [e.a.perfiles.empNorte, null]) {
        await expect(invitar(quien, { email: nuevoEmail(), centro: e.a.centros.norte })).rejects.toMatchObject(
          viola("invitacion_solo_admin"),
        );
      }
    });

    it("C3 / RN-03: rechaza a un admin inactivo o de una empresa inactiva", async () => {
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [e.a.perfiles.adminNorte]);
      await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.b.empresa]);
      await expect(
        invitar(e.a.perfiles.adminNorte, { email: nuevoEmail(), centro: e.a.centros.norte }),
      ).rejects.toMatchObject(viola("invitacion_solo_admin"));
      await expect(invitar(e.b.adminB, { email: nuevoEmail(), centro: e.b.raiz })).rejects.toMatchObject(
        viola("invitacion_solo_admin"),
      );
    });

    it("RN-10: rechaza un correo que ya tiene perfil, también en otra empresa", async () => {
      const { rows } = await su.query<{ email: string }>("SELECT email FROM perfil WHERE id = ANY($1)", [
        [e.a.perfiles.empSur, e.b.adminB],
      ]);
      for (const { email } of rows) {
        await expect(
          invitar(e.a.perfiles.adminRaiz, { email, centro: e.a.centros.raiz }),
        ).rejects.toMatchObject(viola("invitacion_perfil_existente"));
      }
    });

    it("RN-07: rechaza un rol desconocido y un correo sin normalizar", async () => {
      const { adminNorte } = e.a.perfiles;
      const centro = e.a.centros.norte;
      await expect(invitar(adminNorte, { email: nuevoEmail(), centro, rol: "dueño" })).rejects.toMatchObject({ code: "23514" });
      await expect(invitar(adminNorte, { email: "Mayus@Ejemplo.test", centro })).rejects.toMatchObject({ code: "23514" });
    });

    it("C3: volver a invitar anula la anterior, pero no la de otro admin fuera de su alcance", async () => {
      const { email, hash } = await invitada();
      const deSur = nuevoHash();
      await invitar(e.a.perfiles.adminRaiz, { email, centro: e.a.centros.sur, hash: deSur });
      expect(await consultar(hash)).toHaveLength(0);

      await invitada({ email });
      expect(await consultar(deSur)).toHaveLength(1);
    });
  });

  it("C3: dos invitaciones simultáneas al mismo correo dejan viva solo la última", async () => {
    const email = nuevoEmail();
    const [primera, segunda] = [nuevoHash(), nuevoHash()];
    const { adminNorte } = e.a.perfiles;
    await otra.query("BEGIN");
    await otra.query("SELECT set_config('app.usuario_id', $1, true)", [adminNorte]);
    await otra.query("SELECT * FROM app_invitacion_crear($1, 'Iván', 'empleado', $2, $3)", [
      email,
      e.a.centros.norte,
      primera,
    ]);
    const creando = invitar(adminNorte, { email, centro: e.a.centros.norte, hash: segunda });
    await new Promise((resolver) => setTimeout(resolver, 200));
    await otra.query("COMMIT");
    await creando;
    expect(await consultar(primera)).toHaveLength(0);
    expect(await consultar(segunda)).toHaveLength(1);
  });

  describe("Aceptar", () => {
    it("C3: crea la cuenta verificada y el perfil con el rol y el centro de la invitación", async () => {
      const { email, hash, id } = await invitada({ rol: "admin" });
      const r = await aceptar(hash);
      expect(r).toEqual({ usuario_id: expect.any(String), hash_vigente: NUEVO, cuenta_previa: false });
      expect(await cuentaDe(email)).toMatchObject({ id: r.usuario_id, hash: NUEVO, verificado: true, nombre: "Iván" });
      const { rows } = await su.query(
        "SELECT empresa_id, centro_costo_id, rol, email, nombre_completo, activo FROM perfil WHERE id = $1",
        [r.usuario_id],
      );
      expect(rows).toEqual([
        {
          empresa_id: e.a.empresa,
          centro_costo_id: e.a.centros.norte1,
          rol: "admin",
          email,
          nombre_completo: "Iván",
          activo: true,
        },
      ]);
      const { rows: guardada } = await su.query("SELECT aceptada_en IS NOT NULL AS a FROM invitacion WHERE id = $1", [id]);
      expect(guardada).toEqual([{ a: true }]);
    });

    it("C3: sirve una sola vez", async () => {
      const { hash } = await invitada();
      await aceptar(hash);
      await expect(aceptar(hash)).rejects.toMatchObject(viola("invitacion_vigente"));
    });

    it("C3: caducada o desconocida no vale ni deja una cuenta huérfana", async () => {
      const { hash, id, email } = await invitada();
      await su.query("UPDATE invitacion SET expira_en = now() - interval '1 second' WHERE id = $1", [id]);
      await expect(aceptar(hash)).rejects.toMatchObject(viola("invitacion_vigente"));
      await expect(aceptar(nuevoHash())).rejects.toMatchObject(viola("invitacion_vigente"));
      expect(await consultar(hash)).toEqual([]);
      expect(await cuentaDe(email)).toBeUndefined();
    });

    it.each<[string, (x: Escenario) => [string, string[]]]>([
      ["fue dado de baja", (x) => ["UPDATE perfil SET activo = false WHERE id = $1", [x.a.perfiles.adminNorte]]],
      ["ya no es admin", (x) => ["UPDATE perfil SET rol = 'empleado' WHERE id = $1", [x.a.perfiles.adminNorte]]],
      [
        "ya no alcanza ese centro",
        (x) => ["UPDATE perfil SET centro_costo_id = $2 WHERE id = $1", [x.a.perfiles.adminNorte, x.a.centros.sur]],
      ],
      ["es de una empresa suspendida (RN-03)", (x) => ["UPDATE empresa SET activa = false WHERE id = $1", [x.a.empresa]]],
    ])("C3: no vale si quien invitó %s", async (_caso, cambio) => {
      const { hash, email } = await invitada();
      await su.query(...cambio(e));
      expect(await consultar(hash)).toEqual([]);
      await expect(aceptar(hash)).rejects.toMatchObject(viola("invitacion_vigente"));
      expect(await cuentaDe(email)).toBeUndefined();
    });

    it("RNF-08: expulsa a quien registró antes el correo sin verificarlo", async () => {
      const { hash, email } = await invitada();
      const { id } = await crearCuenta(su, { email, nombre: "Intruso", contrasena_hash: HASH });
      await abrirSesion(id);
      await su.query("INSERT INTO identidad_google (sujeto, cuenta_id) VALUES ($1, $2)", [sufijo(), id]);

      await expect(aceptar(hash, null)).rejects.toMatchObject(viola("invitacion_contrasena_requerida"));
      expect(await aceptar(hash)).toEqual({ usuario_id: id, hash_vigente: NUEVO, cuenta_previa: true });
      expect(await cuentaDe(email)).toEqual({
        id,
        nombre: "Iván",
        hash: NUEVO,
        verificado: true,
        sesiones: 0,
        google: false,
      });
    });

    it("C3: una cuenta verificada acepta sin contraseña y conserva la suya", async () => {
      const { hash, email } = await invitada();
      const { id } = await crearCuenta(su, { email, contrasena_hash: HASH, email_verificado_en: new Date() });
      expect(await aceptar(hash, null)).toEqual({ usuario_id: id, hash_vigente: HASH, cuenta_previa: true });
    });

    it("A3: con contraseña nueva cierra las sesiones de la cuenta verificada y conserva su Google", async () => {
      const { hash, email } = await invitada();
      const { id } = await crearCuenta(su, { email, nombre: "Suyo", contrasena_hash: HASH, email_verificado_en: new Date() });
      await abrirSesion(id);
      await su.query("INSERT INTO identidad_google (sujeto, cuenta_id) VALUES ($1, $2)", [sufijo(), id]);
      await aceptar(hash);
      expect(await cuentaDe(email)).toMatchObject({ hash: NUEVO, sesiones: 0, google: true, nombre: "Suyo" });
    });

    it("C3: sin cuenta previa exige contraseña, y consultar lo anticipa", async () => {
      const { hash, email } = await invitada();
      expect(await consultar(hash)).toEqual([
        { empresa: expect.any(String), email, nombre: "Iván", rol: "empleado", requiere_contrasena: true },
      ]);
      await expect(aceptar(hash, null)).rejects.toMatchObject(viola("invitacion_contrasena_requerida"));
      await crearCuenta(su, { email, email_verificado_en: new Date() });
      expect(await consultar(hash)).toMatchObject([{ requiere_contrasena: false }]);
    });

    it("RN-10: quien ya aceptó una invitación no puede aceptar otra", async () => {
      const { hash, email } = await invitada();
      const deB = nuevoHash();
      await invitar(e.b.adminB, { email, centro: e.b.raiz, hash: deB });
      await aceptar(hash);
      await expect(aceptar(deB)).rejects.toMatchObject(viola("invitacion_vigente"));
    });

    it("RN-10: no vale si entretanto obtuvo un perfil por otra vía", async () => {
      const { hash, email } = await invitada();
      const { id } = await crearCuenta(su, { email, email_verificado_en: new Date() });
      await su.query(
        "INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo) VALUES ($1, $2, $3, 'empleado', $4, 'Z')",
        [id, e.b.empresa, e.b.raiz, email],
      );
      await expect(aceptar(hash)).rejects.toMatchObject(viola("invitacion_perfil_existente"));
    });

    it("C3: dos aceptaciones simultáneas del mismo enlace: solo una lo consigue", async () => {
      const { hash } = await invitada();
      await otra.query("BEGIN");
      await otra.query("SELECT * FROM app_invitacion_aceptar($1, $2)", [hash, NUEVO]);
      const segunda = aceptar(hash, HASH).catch((error: unknown) => error);
      await new Promise((resolver) => setTimeout(resolver, 200));
      await otra.query("COMMIT");
      expect(await segunda).toMatchObject(viola("invitacion_vigente"));
    });

    it("C3: anular mientras se acepta espera y no encuentra nada que anular", async () => {
      const { hash, id } = await invitada();
      await otra.query("BEGIN");
      await otra.query("SELECT * FROM app_invitacion_aceptar($1, $2)", [hash, NUEVO]);
      const anulada = anular(e.a.perfiles.adminNorte, id);
      await new Promise((resolver) => setTimeout(resolver, 200));
      await otra.query("COMMIT");
      expect(await anulada).toBe(false);
    });
  });

  const anular = (admin: string, id: string) =>
    comoUsuarioConfirmando(app, admin, async (c) => {
      const { rows } = await c.query<{ ok: boolean }>("SELECT app_invitacion_anular($1) AS ok", [id]);
      return rows[0]?.ok;
    });

  describe("Ver y anular", () => {
    const visibles = (usuario: string) =>
      comoUsuario(app, usuario, async (c) => (await c.query<{ id: string }>("SELECT id FROM invitacion")).rows.map((r) => r.id));

    it("RP-01: cada admin ve solo las de su subárbol; un empleado, ninguna", async () => {
      const { id } = await invitada();
      const { adminRaiz, adminNorte, empNorte } = e.a.perfiles;
      const { id: deSur } = await invitar(adminRaiz, { email: nuevoEmail(), centro: e.a.centros.sur });
      expect(await visibles(adminNorte)).toEqual([id]);
      expect((await visibles(adminRaiz)).sort()).toEqual([id, deSur].sort());
      expect(await visibles(empNorte)).toEqual([]);
      expect(await visibles(e.b.adminB)).toEqual([]);
    });

    it("RNF-08: la app no puede leer el hash del enlace ni escribir la tabla", async () => {
      const { adminNorte } = e.a.perfiles;
      for (const sql of ["SELECT token_hash FROM invitacion", "SELECT * FROM invitacion", "DELETE FROM invitacion"]) {
        await expect(comoUsuario(app, adminNorte, (c) => c.query(sql))).rejects.toMatchObject(sinPermiso);
      }
    });

    it("C3: un admin anula las de su subárbol y el enlace deja de valer; las demás, no", async () => {
      const { id, hash } = await invitada();
      expect(await anular(e.b.adminB, id)).toBe(false);
      expect(await anular(e.a.perfiles.empNorte, id)).toBe(false);
      expect(await anular(e.a.perfiles.adminRaiz, id)).toBe(true);
      await expect(aceptar(hash)).rejects.toMatchObject(viola("invitacion_vigente"));
    });

    it("RNF-10: una invitación aceptada no se anula: queda como constancia", async () => {
      const { id, hash } = await invitada();
      await aceptar(hash);
      expect(await anular(e.a.perfiles.adminNorte, id)).toBe(false);
    });
  });

  it("RNF-08: PUBLIC no puede ejecutar las funciones de invitación", async () => {
    const { rows } = await su.query<{ p: boolean }>(
      `SELECT has_function_privilege('public', oid, 'EXECUTE') AS p FROM pg_proc
        WHERE proname LIKE 'app\\_invitacion\\_%' OR proname = 'admin_alcanza_centro'`,
    );
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => !r.p)).toBe(true);
  });
});
