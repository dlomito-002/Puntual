import { randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comoUsuario, comoUsuarioConfirmando, conectar, conectarComoApp, crearCentro, crearCuenta, crearPerfil, insertar } from "../apoyo.js";
import { crearEscenario, type Escenario, ordenar } from "../seguridad/escenario.js";

describe("Avisos de cambios (RNF-14, RP-05)", () => {
  let su: pg.Client;
  let app: pg.Client;
  let oyente: pg.Client;
  let e: Escenario;
  let recibidos: unknown[] = [];

  beforeAll(async () => {
    [su, app, oyente] = await Promise.all([conectar(), conectarComoApp(), conectarComoApp()]);
    oyente.on("notification", ({ payload }) => {
      const aviso = JSON.parse(payload ?? "null") as { empresa: string };
      // Los demás archivos de pruebas usan la misma base de datos a la vez.
      if (aviso.empresa === e.a.empresa) {
        recibidos = [...recibidos, aviso];
      }
    });
    e = await crearEscenario(su);
    await oyente.query("LISTEN carrousel_cambios");
  });
  beforeEach(async () => {
    e = await crearEscenario(su);
    await avisos();
  });
  afterAll(async () => {
    await Promise.all([su.end(), app.end(), oyente.end()]);
  });

  /** Lo avisado desde la última vez. Una consulta basta: Postgres entrega antes lo pendiente. */
  async function avisos(): Promise<unknown[]> {
    await oyente.query("SELECT 1");
    await new Promise((seguir) => setImmediate(seguir));
    const ultimos = recibidos;
    recibidos = [];
    return ultimos;
  }
  const ejecutar = (quien: string, sql: string, params: unknown[]) =>
    comoUsuarioConfirmando(app, quien, async (c) => (await c.query<{ id: string }>(sql, params)).rows[0]?.id ?? "");
  const solicitar = () =>
    ejecutar(e.a.perfiles.empNorte1, "SELECT app_solicitud_crear($1, $2, $3, $4, $5, NULL) AS id", [
      e.a.parques.pqNorte1,
      e.a.centros.norte1,
      "2026-12-14T18:00:00Z",
      "2026-12-14T20:00:00Z",
      "Cierre del evento del sábado",
    ]);

  it("RNF-14: avisa de cada cambio en jornadas y solicitudes, solo con identificadores", async () => {
    const { empNorte1, adminNorte } = e.a.perfiles;
    const aviso = (tema: string) => ({ tema, persona: empNorte1, empresa: e.a.empresa });
    await ejecutar(empNorte1, "SELECT app_jornada_entrar($1, 14.6349, -90.5069, 5) AS id", [e.a.parques.pqNorte1]);
    expect(await avisos()).toEqual([aviso("jornadas")]);
    await ejecutar(empNorte1, "SELECT app_jornada_salir(14.6349, -90.5069, 5) AS id", []);
    expect(await avisos()).toEqual([aviso("jornadas")]);
    const id = await solicitar();
    expect(await avisos()).toEqual([aviso("solicitudes")]);
    await ejecutar(adminNorte, "SELECT app_solicitud_revisar($1, 'aprobada', NULL)", [id]);
    expect(await avisos()).toEqual([aviso("solicitudes")]);
  });

  it("RNF-14: avisa de las altas enviadas, resueltas y descartadas", async () => {
    const { id: cuenta } = await crearCuenta(su, { email_verificado_en: new Date() });
    const alta = () =>
      insertar(su, "registro_pendiente", {
        cuenta_id: cuenta,
        empresa_id: e.a.empresa,
        email: "ana@ejemplo.test",
        nombre_completo: "Ana",
        puesto: "Jardinera",
      });
    const aviso = { tema: "altas", persona: cuenta, empresa: e.a.empresa };
    const { id } = await alta();
    expect(await avisos()).toEqual([aviso]);
    await ejecutar(e.a.perfiles.adminRaiz, "SELECT app_alta_rechazar($1, 'No')", [id]);
    expect(await avisos()).toEqual([aviso]);
    await su.query("DELETE FROM registro_pendiente WHERE id = $1", [(await alta()).id]);
    expect(await avisos()).toEqual([aviso, aviso]);
  });

  it("C7: avisa de un cambio en la configuración de la empresa, y no de guardar lo mismo", async () => {
    const superadmin = (await crearPerfil(su, e.a.empresa, e.a.centros.sur, { rol: "superadmin" })).id;
    const configurar = () => ejecutar(superadmin, "SELECT app_empresa_configurar($1, $2)", ["America/Bogota", 50]);
    await avisos();
    await configurar();
    expect(await avisos()).toEqual([{ tema: "empresa", persona: null, empresa: e.a.empresa }]);
    await configurar();
    expect(await avisos()).toEqual([]);
  });

  it("RN-02: avisa a la empresa al crear, renombrar o mover centros, una vez por transacción, y no de lo demás", async () => {
    const aviso = { tema: "centros", persona: null, empresa: e.a.empresa };
    await su.query("BEGIN");
    const nuevo = (await crearCentro(su, e.a.empresa, e.a.centros.raiz)).id;
    await crearCentro(su, e.a.empresa, nuevo);
    await su.query("COMMIT");
    expect(await avisos()).toEqual([aviso]);
    await su.query("UPDATE centro_costo SET nombre = 'Bodega central' WHERE id = $1", [nuevo]);
    expect(await avisos()).toEqual([aviso]);
    await su.query("UPDATE centro_costo SET padre_id = $2 WHERE id = $1", [nuevo, e.a.centros.sur]);
    expect(await avisos()).toEqual([aviso]);
    await su.query("UPDATE centro_costo SET jefe_id = NULL WHERE id = $1", [nuevo]);
    expect(await avisos()).toEqual([]);
  });

  it("C9: avisa de cada persona nueva o que cambia, y si la trasladan, en los dos centros", async () => {
    const { norte1, sur } = e.a.centros;
    const { id: persona } = await crearPerfil(su, e.a.empresa, norte1);
    const aviso = (centro: string) => ({ tema: "personas", persona, empresa: e.a.empresa, centro });
    expect(await avisos()).toEqual([aviso(norte1)]);
    const superadmin = (await crearPerfil(su, e.a.empresa, sur, { rol: "superadmin" })).id;
    await avisos();
    const cambiar = (rol: string | null, centro: string | null) =>
      ejecutar(superadmin, "SELECT app_persona_cambiar($1, $2, $3, NULL)", [persona, rol, centro]);
    await cambiar("admin", null);
    expect(await avisos()).toEqual([aviso(norte1)]);
    await cambiar("admin", norte1);
    expect(await avisos()).toEqual([]);
    await cambiar(null, sur);
    const trasladada = await avisos();
    expect(trasladada).toHaveLength(2);
    expect(trasladada).toEqual(expect.arrayContaining([aviso(norte1), aviso(sur)]));
  });

  it("C6: avisa de cada parque nuevo o que cambia, una vez por cada centro afectado", async () => {
    const { norte, norte1, sur, extra } = e.a.centros;
    const { pqNorte1 } = e.a.parques;
    const superadmin = (await crearPerfil(su, e.a.empresa, sur, { rol: "superadmin" })).id;
    await avisos();
    const aviso = (centro: string) => ({ tema: "parques", persona: null, empresa: e.a.empresa, centro });
    const enOrden = (lista: unknown[]) => [...(lista as { centro: string }[])].sort((x, y) => x.centro.localeCompare(y.centro));
    const editar = (nombre: string | null, centro: string | null) =>
      ejecutar(superadmin, "SELECT app_parque_editar($1, NULL, $2, NULL, NULL, NULL, NULL, $3, NULL)", [pqNorte1, nombre, centro]);
    const cambiarCentro = (activo: boolean) =>
      ejecutar(superadmin, "SELECT app_parque_centro_cambiar($1, $2, $3)", [pqNorte1, extra, activo]);

    await ejecutar(superadmin, "SELECT app_parque_crear('PQ-NUEVO', 'Nuevo', NULL, 14.6, -90.5, 100, $1) AS id", [norte]);
    expect(await avisos()).toEqual([aviso(norte)]);
    // A quien trabaja en sus centros habilitados y a quien los gestiona.
    await editar("Otro nombre", null);
    expect(enOrden(await avisos())).toEqual(enOrden([aviso(norte1), aviso(extra)]));
    // También al centro principal de antes, que deja de estar habilitado.
    await editar(null, sur);
    expect(enOrden(await avisos())).toEqual(enOrden([aviso(norte1), aviso(sur), aviso(extra)]));
    await cambiarCentro(false);
    expect(await avisos()).toEqual([aviso(extra)]);
    // Los centros desactivados ya no se enteran de lo que cambie después.
    await editar("Nombre final", null);
    expect(await avisos()).toEqual([aviso(sur)]);
    await cambiarCentro(true);
    expect(await avisos()).toEqual([aviso(extra)]);
    // Guardar lo mismo no es un cambio.
    await cambiarCentro(true);
    await editar("Nombre final", sur);
    expect(await avisos()).toEqual([]);
  });

  it("RNF-14: lo que no se confirma no se avisa", async () => {
    await comoUsuario(app, e.a.perfiles.empNorte1, (c) =>
      c.query("SELECT app_jornada_entrar($1, 14.6349, -90.5069, 5)", [e.a.parques.pqNorte1]),
    );
    expect(await avisos()).toEqual([]);
  });

  const lectores = async (sql: string, params: string[]) =>
    ordenar((await app.query<{ id: string }>(sql, params)).rows.map((r) => r.id));
  const deLaPersona = (persona: string) => lectores("SELECT id FROM app_lectores_de_persona($1) AS id", [persona]);

  /** Quién ve a la persona según la regla de lectura de las políticas. */
  async function segunLaPolitica(persona: string, todos: string[]): Promise<string[]> {
    const ven: string[] = [];
    for (const lector of todos) {
      const ve = await comoUsuario(app, lector, async (c) => {
        const { rows } = await c.query("SELECT 1 FROM app_personas_en_alcance() AS id WHERE id = $1", [persona]);
        return rows.length > 0;
      });
      if (ve) {
        ven.push(lector);
      }
    }
    return ordenar(ven);
  }

  it("RP-05: los lectores de una persona son justo quienes pueden leerla según RLS", async () => {
    const todos = [...Object.values(e.a.perfiles), e.b.adminB];
    const comprobar = async () => {
      for (const persona of todos) {
        expect(await deLaPersona(persona)).toEqual(await segunLaPolitica(persona, todos));
      }
    };
    await comprobar();
    const { adminRaiz, adminNorte, empNorte1 } = e.a.perfiles;
    expect(await deLaPersona(empNorte1)).toEqual(ordenar([adminRaiz, adminNorte, empNorte1]));

    // RP-02 y RP-03: cuenta el perfil de ahora, no el de cuando se conectaron.
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [adminRaiz]);
    await su.query("UPDATE perfil SET rol = 'empleado' WHERE id = $1", [adminNorte]);
    await comprobar();
    expect(await deLaPersona(empNorte1)).toEqual([empNorte1]);

    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [empNorte1]);
    await comprobar();
    await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.a.empresa]);
    await comprobar();
    expect(await deLaPersona(e.a.perfiles.empSur)).toEqual([]);
  });

  it("RP-05: de un alta se enteran quien la pidió y los admins activos de esa empresa", async () => {
    const { id: cuenta } = await crearCuenta(su);
    const deAlta = () => lectores("SELECT id FROM app_lectores_de_alta($1, $2) AS id", [cuenta, e.a.empresa]);
    const { adminRaiz, adminNorte } = e.a.perfiles;
    expect(await deAlta()).toEqual(ordenar([cuenta, adminRaiz, adminNorte]));
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [adminNorte]);
    expect(await deAlta()).toEqual(ordenar([cuenta, adminRaiz]));
    await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.a.empresa]);
    expect(await deAlta()).toEqual([cuenta]);
  });

  it("RP-05: de un cambio en una persona se enteran ella, aunque esté de baja, y quien gestiona ese centro", async () => {
    const { adminRaiz, adminNorte, empNorte1 } = e.a.perfiles;
    const { norte1, sur } = e.a.centros;
    const superadmin = (await crearPerfil(su, e.a.empresa, sur, { rol: "superadmin" })).id;
    const del = (centro: string) => lectores("SELECT id FROM app_lectores_de_perfil($1, $2) AS id", [empNorte1, centro]);
    expect(await del(norte1)).toEqual(ordenar([empNorte1, adminNorte, adminRaiz, superadmin]));
    // El centro del que la trasladaron: quien la gestionaba tiene que quitarla de sus listas.
    expect(await del(sur)).toEqual(ordenar([empNorte1, adminRaiz, superadmin]));
    await su.query("UPDATE perfil SET activo = false WHERE id = ANY($1)", [[empNorte1, adminNorte, superadmin]]);
    expect(await del(norte1)).toEqual(ordenar([empNorte1, adminRaiz]));
    await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.a.empresa]);
    expect(await del(norte1)).toEqual([empNorte1]);
  });

  it("RP-05: de un parque se enteran quien trabaja en sus centros habilitados y quien los gestiona: todos los que lo leen", async () => {
    const { adminRaiz, adminNorte, empNorte1, empExtra } = e.a.perfiles;
    const { norte1, extra, sur } = e.a.centros;
    const deCentro = (centro: string) => lectores("SELECT id FROM app_lectores_de_centro($1) AS id", [centro]);
    const superadmin = (await crearPerfil(su, e.a.empresa, sur, { rol: "superadmin" })).id;
    const deBaja = (await crearPerfil(su, e.a.empresa, extra, { activo: false })).id;
    expect(await deCentro(extra)).toEqual(ordenar([empExtra, adminRaiz, superadmin]));
    expect(await deCentro(norte1)).toEqual(ordenar([empNorte1, adminNorte, adminRaiz, superadmin]));

    const todos = [...Object.values(e.a.perfiles), superadmin, deBaja, e.b.adminB];
    for (const parque of Object.values(e.a.parques)) {
      const { rows } = await su.query<{ id: string }>(
        "SELECT centro_costo_id AS id FROM parque_centro WHERE parque_id = $1 AND activo",
        [parque],
      );
      const avisados = new Set((await Promise.all(rows.map(({ id }) => deCentro(id)))).flat());
      for (const persona of todos) {
        const lee = await comoUsuario(app, persona, async (c) => {
          const { rowCount } = await c.query("SELECT 1 FROM parque WHERE id = $1", [parque]);
          return rowCount === 1;
        });
        expect(!lee || avisados.has(persona), `${persona} lee ${parque}`).toBe(true);
      }
    }

    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [adminRaiz]);
    expect(await deCentro(extra)).toEqual(ordenar([empExtra, superadmin]));
    await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.a.empresa]);
    expect(await deCentro(extra)).toEqual([]);
  });

  it("RP-05: los lectores de una empresa son justo quienes pueden leerla según RLS", async () => {
    const todos = [...Object.values(e.a.perfiles), e.b.adminB];
    const segunLaPolitica = async () => {
      const ven: string[] = [];
      for (const lector of todos) {
        const { rowCount } = await comoUsuario(app, lector, (c) => c.query("SELECT 1 FROM empresa WHERE id = $1", [e.a.empresa]));
        if (rowCount) {
          ven.push(lector);
        }
      }
      return ordenar(ven);
    };
    const lectoresDeA = () => lectores("SELECT id FROM app_lectores_de_empresa($1) AS id", [e.a.empresa]);
    expect(await lectoresDeA()).toEqual(ordenar(Object.values(e.a.perfiles)));
    expect(await lectoresDeA()).toEqual(await segunLaPolitica());

    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [e.a.perfiles.empSur]);
    expect(await lectoresDeA()).toHaveLength(Object.keys(e.a.perfiles).length - 1);
    expect(await lectoresDeA()).toEqual(await segunLaPolitica());
    await su.query("UPDATE empresa SET activa = false WHERE id = $1", [e.a.empresa]);
    expect(await lectoresDeA()).toEqual([]);
    expect(await segunLaPolitica()).toEqual([]);
  });

  it("RNF-03: de varias sesiones, dice cuáles siguen vivas", async () => {
    const sesion = async (vigencia: string) => {
      const hash = randomBytes(32);
      await su.query(
        `INSERT INTO sesion (token_hash, usuario_id, creado_en, expira_en)
         VALUES ($1, $2, now() - interval '2 hours', now() + $3::interval)`,
        [hash, e.a.perfiles.empSur, vigencia],
      );
      return hash;
    };
    const viva = await sesion("1 hour");
    const caducada = await sesion("-1 hour");
    const { rows } = await app.query<{ hash: Buffer }>("SELECT hash FROM app_sesiones_vigentes($1) AS hash", [
      [viva, caducada, randomBytes(32)],
    ]);
    expect(rows.map((r) => r.hash.toString("hex"))).toEqual([viva.toString("hex")]);
  });

  it("RNF-08: PUBLIC no puede ejecutar las funciones de avisos", async () => {
    const { rows } = await su.query<{ p: boolean }>(
      `SELECT has_function_privilege('public', oid, 'EXECUTE') AS p FROM pg_proc
        WHERE proname IN ('avisar_cambio', 'app_lectores_de_persona', 'app_lectores_de_alta', 'app_sesiones_vigentes')`,
    );
    expect(rows).toEqual([{ p: false }, { p: false }, { p: false }, { p: false }]);
  });
});
