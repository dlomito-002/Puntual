import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  comoUsuario,
  comoUsuarioConfirmando,
  conectar,
  conectarComoApp,
  crearCuenta,
  crearPuesto,
  sufijo,
} from "../apoyo.js";
import { crearEscenario, type Escenario } from "../seguridad/escenario.js";

const sinPermiso = { code: "42501" };
const viola = (constraint: string) => ({ code: "23514", constraint });
const HASH = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA";
const NUEVO = "$argon2id$v=19$m=19456,t=2,p=1$bnVldmFzYWw$bnVldm9oYXNobnVldm9oYXNo";
const ID_INEXISTENTE = "00000000-0000-0000-0000-000000000009";
const nuevoHash = (): Buffer => createHash("sha256").update(randomBytes(32)).digest();
const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

interface Solicitante {
  id: string;
  email: string;
  sesion: Buffer;
}

describe("Altas con código de empresa (A4, C2, RN-11, RN-12)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let otra: pg.Client;
  let e: Escenario;
  let codigo: string;

  beforeAll(async () => {
    [su, app, otra] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp()]);
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
    codigo = await codigoDe(e.a.empresa);
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), otra.end()]);
  });

  const codigoDe = async (empresa: string): Promise<string> =>
    (await su.query<{ codigo: string }>("SELECT codigo FROM empresa WHERE id = $1", [empresa])).rows[0]?.codigo ?? "";
  const abrirSesion = async (cuenta: string): Promise<Buffer> => {
    const hash = nuevoHash();
    await su.query("INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES ($1, $2, now() + interval '1 hour')", [
      hash,
      cuenta,
    ]);
    return hash;
  };
  /** Cuenta nueva sin perfil, con el correo confirmado y la sesión abierta (A2). */
  async function solicitante(datos: Record<string, unknown> = {}): Promise<Solicitante> {
    const email = `alta-${sufijo()}@ejemplo.test`;
    const { id } = await crearCuenta(su, { email, nombre: "Nombre de la cuenta", contrasena_hash: HASH, email_verificado_en: new Date(), ...datos });
    return { id, email, sesion: await abrirSesion(id) };
  }
  const solicitar = (quien: Pick<Solicitante, "id" | "sesion">, cambios: { codigo?: string; puesto?: string } = {}, cliente = app) =>
    comoUsuarioConfirmando(cliente, quien.id, async (c) => {
      const { rows } = await c.query<{ id: string }>("SELECT app_alta_solicitar($1, 'Ana Pérez', $2, $3) AS id", [
        cambios.codigo ?? codigo,
        cambios.puesto ?? "Especialista",
        quien.sesion,
      ]);
      return rows[0]?.id as string;
    });
  async function pendiente(): Promise<Solicitante & { alta: string }> {
    const quien = await solicitante();
    return { ...quien, alta: await solicitar(quien) };
  }
  /** Estado que ya no se alcanza por la app: prueba la defensa en profundidad del trigger. */
  const desverificar = (cuenta: string) => su.query("UPDATE cuenta SET email_verificado_en = NULL WHERE id = $1", [cuenta]);
  const SQL_APROBAR = "SELECT app_alta_aprobar($1, $2, $3)";
  const aprobar = (admin: string | null, alta: string, centro: string, puesto: string | null = null) =>
    comoUsuarioConfirmando(app, admin, (c) => c.query(SQL_APROBAR, [alta, centro, puesto]));
  const rechazar = (admin: string | null, alta: string, motivo = "No te conocemos") =>
    comoUsuarioConfirmando(app, admin, (c) => c.query("SELECT app_alta_rechazar($1, $2)", [alta, motivo]));
  const altaDe = async (cuenta: string) =>
    (
      await su.query(
        `SELECT id, empresa_id, email, nombre_completo, puesto, estado, centro_costo_id, puesto_id,
                motivo_rechazo, revisado_por, revisado_en IS NOT NULL AS revisado
           FROM registro_pendiente WHERE cuenta_id = $1 ORDER BY creado_en`,
        [cuenta],
      )
    ).rows;
  const perfilDe = async (cuenta: string) =>
    (
      await su.query(
        "SELECT empresa_id, centro_costo_id, rol, email, nombre_completo, puesto, puesto_id, activo FROM perfil WHERE id = $1",
        [cuenta],
      )
    ).rows[0];

  describe("Solicitar (A4)", () => {
    it("A4: queda pendiente en la empresa del código, sin distinguir mayúsculas, y sin dar perfil", async () => {
      const quien = await solicitante();
      const id = await solicitar(quien, { codigo: codigo.toLowerCase(), puesto: "Jardinera" });
      expect(await altaDe(quien.id)).toEqual([
        {
          id,
          empresa_id: e.a.empresa,
          email: quien.email,
          nombre_completo: "Ana Pérez",
          puesto: "Jardinera",
          estado: "pendiente",
          centro_costo_id: null,
          puesto_id: null,
          motivo_rechazo: null,
          revisado_por: null,
          revisado: false,
        },
      ]);
      expect(await perfilDe(quien.id)).toBeUndefined();
    });

    it("RNF-08: exige el correo confirmado, antes de decir si el código vale", async () => {
      const quien = await solicitante({ email_verificado_en: null });
      for (const cual of [codigo, "NO-EXISTE"]) {
        await expect(solicitar(quien, { codigo: cual })).rejects.toMatchObject(viola("alta_correo_verificado"));
      }
      expect(await altaDe(quien.id)).toEqual([]);
    });

    it("A4 / RN-03: rechaza igual un código desconocido y el de una empresa inactiva", async () => {
      const quien = await solicitante();
      const inactiva = await codigoDe(e.b.empresa);
      await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.b.empresa]);
      for (const malo of ["NO-EXISTE", inactiva]) {
        await expect(solicitar(quien, { codigo: malo })).rejects.toMatchObject(viola("alta_codigo_empresa"));
      }
    });

    it("A4: volver a enviarla sustituye la pendiente, también si cambia de empresa", async () => {
      const { alta, ...quien } = await pendiente();
      const nueva = await solicitar(quien, { codigo: await codigoDe(e.b.empresa), puesto: "Vigilante" });
      expect(nueva).not.toBe(alta);
      expect(await altaDe(quien.id)).toMatchObject([{ id: nueva, empresa_id: e.b.empresa, puesto: "Vigilante" }]);
    });

    it("RN-10: quien ya tiene perfil no puede solicitarla", async () => {
      const id = e.a.perfiles.empSur;
      await expect(solicitar({ id, sesion: await abrirSesion(id) })).rejects.toMatchObject(viola("alta_sin_perfil"));
    });

    it("RNF-08: exige una sesión viva y propia", async () => {
      const quien = await solicitante();
      const ajena = await solicitante();
      await expect(solicitar({ id: quien.id, sesion: ajena.sesion })).rejects.toMatchObject(viola("alta_sesion_vigente"));
      await su.query("DELETE FROM sesion WHERE usuario_id = $1", [quien.id]);
      await expect(solicitar(quien)).rejects.toMatchObject(viola("alta_sesion_vigente"));
    });

    it("RNF-08: si la cuenta se recupera a la vez, la solicitud de quien la ocupaba no entra", async () => {
      const quien = await solicitante();
      const enlace = nuevoHash();
      await comoUsuarioConfirmando(app, null, (c) =>
        c.query("SELECT app_recuperacion_emitir($1, $2, interval '1 hour')", [quien.email, enlace]),
      );
      await otra.query("BEGIN");
      await otra.query("SELECT * FROM app_recuperacion_consumir($1, $2)", [enlace, NUEVO]);
      const intento = solicitar(quien).catch((error: unknown) => error);
      await esperar(200);
      await otra.query("COMMIT");
      expect(await intento).toMatchObject(viola("alta_sesion_vigente"));
    });

    it("RNF-08: al verificar el correo se descarta lo que pidió quien lo registró antes", async () => {
      const quien = await pendiente();
      await desverificar(quien.id);
      await su.query("UPDATE cuenta SET email_verificado_en = now() WHERE id = $1", [quien.id]);
      expect(await altaDe(quien.id)).toEqual([]);
    });

    it("RNF-08: cambiar el correo de la cuenta también la descarta; cambiar otro dato, no", async () => {
      const quien = await pendiente();
      await su.query("UPDATE cuenta SET nombre = 'Otro', email_verificado_en = now() WHERE id = $1", [quien.id]);
      expect(await altaDe(quien.id)).toMatchObject([{ id: quien.alta }]);
      await su.query("UPDATE cuenta SET email = $2 WHERE id = $1", [quien.id, `nuevo-${sufijo()}@ejemplo.test`]);
      expect(await altaDe(quien.id)).toEqual([]);
    });
  });

  describe("Aprobar (C2)", () => {
    it("RN-11 / RN-12: crea un empleado en el centro elegido, con el nombre y el puesto declarados", async () => {
      const quien = await pendiente();
      const { adminNorte } = e.a.perfiles;
      await aprobar(adminNorte, quien.alta, e.a.centros.norte1, e.a.puesto);
      expect(await perfilDe(quien.id)).toEqual({
        empresa_id: e.a.empresa,
        centro_costo_id: e.a.centros.norte1,
        rol: "empleado",
        email: quien.email,
        nombre_completo: "Ana Pérez",
        puesto: "Especialista",
        puesto_id: e.a.puesto,
        activo: true,
      });
      expect(await altaDe(quien.id)).toMatchObject([
        {
          estado: "aprobado",
          centro_costo_id: e.a.centros.norte1,
          puesto_id: e.a.puesto,
          revisado_por: adminNorte,
          revisado: true,
        },
      ]);
    });

    it("C2: el puesto del catálogo es opcional", async () => {
      const quien = await pendiente();
      await aprobar(e.a.perfiles.adminNorte, quien.alta, e.a.centros.norte);
      expect(await perfilDe(quien.id)).toMatchObject({ puesto: "Especialista", puesto_id: null });
    });

    it("A4: las sesiones abiertas pasan a tener el perfil, sin volver a entrar", async () => {
      const quien = await pendiente();
      const ajena = await solicitante();
      await aprobar(e.a.perfiles.adminNorte, quien.alta, e.a.centros.norte1);
      const { rows } = await app.query("SELECT * FROM app_sesion_validar($1)", [quien.sesion]);
      expect(rows).toEqual([
        { usuario_id: quien.id, empresa_id: e.a.empresa, rol: "empleado", centro_costo_id: e.a.centros.norte1 },
      ]);
      const { rows: intacta } = await app.query("SELECT * FROM app_sesion_validar($1)", [ajena.sesion]);
      expect(intacta).toMatchObject([{ empresa_id: null, rol: null }]);
    });

    it("RN-11: rechaza un centro fuera de su subárbol, de otra empresa o inexistente", async () => {
      const quien = await pendiente();
      for (const centro of [e.a.centros.sur, e.a.centros.raiz, e.b.raiz, ID_INEXISTENTE]) {
        await expect(aprobar(e.a.perfiles.adminNorte, quien.alta, centro)).rejects.toMatchObject(
          viola("alta_centro_en_alcance"),
        );
      }
      expect(await perfilDe(quien.id)).toBeUndefined();
    });

    it("C2: rechaza un puesto de otra empresa, inactivo o inexistente", async () => {
      const quien = await pendiente();
      const { id: retirado } = await crearPuesto(su, e.a.empresa, { activo: false });
      for (const puesto of [e.b.puesto, retirado, ID_INEXISTENTE]) {
        await expect(aprobar(e.a.perfiles.adminNorte, quien.alta, e.a.centros.norte, puesto)).rejects.toMatchObject(
          viola("alta_puesto_valido"),
        );
      }
    });

    it("RN-01: un admin de otra empresa no puede resolverla ni saber que existe", async () => {
      const quien = await pendiente();
      await expect(aprobar(e.b.adminB, quien.alta, e.b.raiz)).rejects.toMatchObject(viola("alta_pendiente"));
      await expect(rechazar(e.b.adminB, quien.alta)).rejects.toMatchObject(viola("alta_pendiente"));
      await expect(rechazar(e.b.adminB, ID_INEXISTENTE)).rejects.toMatchObject(viola("alta_pendiente"));
    });

    it("RN-07: ni un empleado, ni un admin de baja, ni quien la pidió pueden resolverla", async () => {
      const quien = await pendiente();
      await su.query("UPDATE perfil SET activo = false WHERE id = $1", [e.a.perfiles.adminNorte]);
      for (const otro of [e.a.perfiles.empNorte, e.a.perfiles.adminNorte, quien.id, null]) {
        await expect(aprobar(otro, quien.alta, e.a.centros.norte)).rejects.toMatchObject(viola("alta_solo_admin"));
        await expect(rechazar(otro, quien.alta)).rejects.toMatchObject(viola("alta_solo_admin"));
      }
    });

    it("C2: se resuelve una sola vez", async () => {
      const { adminNorte, adminRaiz } = e.a.perfiles;
      const aprobada = await pendiente();
      await aprobar(adminNorte, aprobada.alta, e.a.centros.norte);
      await expect(rechazar(adminRaiz, aprobada.alta)).rejects.toMatchObject(viola("alta_pendiente"));
      const rechazada = await pendiente();
      await rechazar(adminNorte, rechazada.alta);
      await expect(aprobar(adminRaiz, rechazada.alta, e.a.centros.norte)).rejects.toMatchObject(viola("alta_pendiente"));
    });

    it("C2: dos admins a la vez: el segundo espera y ve que ya está resuelta", async () => {
      const quien = await pendiente();
      await otra.query("BEGIN");
      await otra.query("SELECT set_config('app.usuario_id', $1, true)", [e.a.perfiles.adminRaiz]);
      await otra.query(SQL_APROBAR, [quien.alta, e.a.centros.sur, null]);
      const segundo = aprobar(e.a.perfiles.adminNorte, quien.alta, e.a.centros.norte).catch((error: unknown) => error);
      await esperar(200);
      await otra.query("COMMIT");
      expect(await segundo).toMatchObject(viola("alta_pendiente"));
      expect(await perfilDe(quien.id)).toMatchObject({ centro_costo_id: e.a.centros.sur });
    });

    it("RNF-08: si la cuenta se recupera mientras se aprueba, gana la recuperación y no hay interbloqueo", async () => {
      const quien = await pendiente();
      await desverificar(quien.id);
      await su.query("BEGIN");
      await su.query("SELECT 1 FROM cuenta WHERE id = $1 FOR UPDATE", [quien.id]);
      const intento = aprobar(e.a.perfiles.adminNorte, quien.alta, e.a.centros.norte).catch((error: unknown) => error);
      await esperar(200);
      await su.query("UPDATE cuenta SET email_verificado_en = now() WHERE id = $1", [quien.id]);
      await su.query("COMMIT");
      expect(await intento).toMatchObject(viola("alta_pendiente"));
      expect(await perfilDe(quien.id)).toBeUndefined();
    });

    it("RN-10: aprobar el alta anula las invitaciones pendientes a ese correo", async () => {
      const quien = await pendiente();
      await comoUsuarioConfirmando(app, e.b.adminB, (c) =>
        c.query("SELECT app_invitacion_crear($1, 'Ana', 'admin', $2, $3)", [quien.email, e.b.raiz, nuevoHash()]),
      );
      await aprobar(e.a.perfiles.adminNorte, quien.alta, e.a.centros.norte);
      const { rows } = await su.query("SELECT 1 FROM invitacion WHERE email = $1", [quien.email]);
      expect(rows).toEqual([]);
    });

    it("RN-10: aceptar una invitación retira el alta pendiente", async () => {
      const quien = await pendiente();
      const enlace = nuevoHash();
      await comoUsuarioConfirmando(app, e.b.adminB, (c) =>
        c.query("SELECT app_invitacion_crear($1, 'Ana', 'empleado', $2, $3)", [quien.email, e.b.raiz, enlace]),
      );
      await comoUsuarioConfirmando(app, null, (c) => c.query("SELECT app_invitacion_aceptar($1, NULL)", [enlace]));
      expect(await altaDe(quien.id)).toEqual([]);
      expect(await perfilDe(quien.id)).toMatchObject({ empresa_id: e.b.empresa });
    });
  });

  describe("Rechazar (C2)", () => {
    it("C2 / A4: exige un motivo, la persona lo ve y puede volver a enviarla", async () => {
      const quien = await pendiente();
      const { adminNorte } = e.a.perfiles;
      await expect(rechazar(adminNorte, quien.alta, "  ")).rejects.toMatchObject(viola("registro_pendiente_motivo"));
      await rechazar(adminNorte, quien.alta, "Falta tu apellido");
      expect(
        await comoUsuario(app, quien.id, async (c) => (await c.query("SELECT estado, motivo_rechazo FROM registro_pendiente")).rows),
      ).toEqual([{ estado: "rechazado", motivo_rechazo: "Falta tu apellido" }]);

      await solicitar(quien);
      expect(await altaDe(quien.id)).toMatchObject([
        { estado: "rechazado", revisado_por: adminNorte, revisado: true },
        { estado: "pendiente", motivo_rechazo: null },
      ]);
    });
  });

  describe("Permisos", () => {
    const visibles = (usuario: string | null) =>
      comoUsuario(app, usuario, async (c) =>
        (await c.query<{ id: string }>("SELECT id FROM registro_pendiente")).rows.map((r) => r.id),
      );

    it("RP-01: cada persona ve la suya; un admin, las pendientes de su empresa; nadie más", async () => {
      const una = await pendiente();
      const dos = await pendiente();
      expect(await visibles(una.id)).toEqual([una.alta]);
      expect((await visibles(e.a.perfiles.adminNorte)).sort()).toEqual([una.alta, dos.alta].sort());
      for (const otro of [e.a.perfiles.empNorte, e.b.adminB, null]) {
        expect(await visibles(otro)).toEqual([]);
      }
      await rechazar(e.a.perfiles.adminNorte, una.alta);
      expect(await visibles(e.a.perfiles.adminNorte)).toEqual([dos.alta]);
    });

    it("RP-01: la app no escribe la tabla ni lee quién la revisó", async () => {
      const quien = await pendiente();
      for (const sql of [
        "SELECT revisado_por FROM registro_pendiente",
        "UPDATE registro_pendiente SET estado = 'aprobado'",
        "DELETE FROM registro_pendiente",
      ]) {
        await expect(comoUsuario(app, quien.id, (c) => c.query(sql))).rejects.toMatchObject(sinPermiso);
      }
    });

    it("RN-11: ni el sistema puede guardar una resolución incompleta", async () => {
      const quien = await pendiente();
      await expect(
        su.query("UPDATE registro_pendiente SET estado = 'aprobado' WHERE id = $1", [quien.alta]),
      ).rejects.toMatchObject(viola("registro_pendiente_resolucion"));
    });

    it("RNF-08: PUBLIC no puede ejecutar las funciones de altas", async () => {
      const { rows } = await su.query<{ p: boolean }>(
        `SELECT has_function_privilege('public', oid, 'EXECUTE') AS p FROM pg_proc
          WHERE proname LIKE 'app\\_alta\\_%' OR proname LIKE '%descartar\\_altas'`,
      );
      expect(rows).toHaveLength(5);
      expect(rows.every((r) => !r.p)).toBe(true);
    });
  });
});
