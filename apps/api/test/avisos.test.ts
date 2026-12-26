import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { esquemaAviso } from "@carrousel/esquemas";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Avisos, CONEXIONES_POR_PERSONA } from "../src/avisos/avisos.js";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../src/base-datos/base-datos.js";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, hacerSuperadmin, levantarApp } from "./apoyo.js";

const ESPERA = { timeout: 5000, interval: 20 };
const aviso = (tema: string, propio: boolean) => ({ tema, propio });

/** Cliente SSE mínimo: guarda los avisos y sabe si el servidor cortó. */
interface Canal {
  estado: number;
  cabeceras: Headers;
  texto: () => string;
  avisos: () => unknown[];
  cortado: () => boolean;
  cerrar: () => void;
}

describe("Avisos en tiempo real (RNF-14, RP-05)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let base: string;
  let equipo: Equipo;
  let parque: string;
  let canales: Canal[] = [];

  beforeAll(async () => {
    app = await levantarApp();
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    parque = await insertar(
      `INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, centro_costo_id)
       VALUES ($1, $2, 'Parque', 14.6, -90.5, $3) RETURNING id`,
      [equipo.empresa, `PQ-${randomUUID().slice(0, 8)}`, equipo.rama],
    );
  });
  afterEach(() => {
    for (const canal of canales) {
      canal.cerrar();
    }
    canales = [];
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const insertar = async (sql: string, params: unknown[]): Promise<string> =>
    (await su.query<{ id: string }>(sql, params)).rows[0]?.id ?? "";

  const nuevaPersona = (rol: string): Promise<string> =>
    insertar(
      `WITH c AS (INSERT INTO cuenta (email, nombre) VALUES ($1, 'Otra') RETURNING id, email)
       INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo)
       SELECT id, $2, $3, $4, email, 'Otra' FROM c RETURNING id`,
      [`otra-${randomUUID().slice(0, 8)}@ejemplo.test`, equipo.empresa, equipo.rama, rol],
    );

  async function abrir(cookie?: string, url = base): Promise<Canal> {
    const control = new AbortController();
    const r = await fetch(`${url}/avisos`, { signal: control.signal, ...(cookie ? { headers: { cookie } } : {}) });
    let texto = "";
    let cortado = false;
    const leer = async () => {
      for await (const trozo of r.body ?? []) {
        texto += Buffer.from(trozo).toString();
      }
    };
    void leer()
      .catch(() => undefined)
      .finally(() => {
        cortado = true;
      });
    const canal: Canal = {
      estado: r.status,
      cabeceras: r.headers,
      texto: () => texto,
      avisos: () => [...texto.matchAll(/^data: (\{.*)$/gm)].map((m) => esquemaAviso.parse(JSON.parse(m[1] ?? "null"))),
      cortado: () => cortado,
      cerrar: () => control.abort(),
    };
    canales = [...canales, canal];
    return canal;
  }
  /** Crear personas también avisa (C9): que no le llegue tarde a un canal que se abre después. */
  async function alDia(): Promise<void> {
    const avisos = app.get(Avisos);
    // Por la conexión que escucha: Postgres entrega antes lo que tuviera pendiente.
    await avisos["escucha"].consultar("SELECT 1", []);
    await vi.waitFor(() => expect(avisos["repartiendo"]).toBe(false), ESPERA);
  }
  const abrirComo = async (persona: string) => {
    const cookie = await crearSesion(su, persona);
    await alDia();
    return abrir(cookie);
  };
  const recibe = (canal: Canal, avisos: unknown[]) => vi.waitFor(() => expect(canal.avisos()).toEqual(avisos), ESPERA);
  const post = (url: string, cookie: string, payload: object) =>
    app.inject({ method: "POST", url, headers: { cookie }, payload });
  const marcar = async (persona = equipo.empleado) =>
    expect(
      (
        await post("/jornadas/entrada", await crearSesion(su, persona), {
          parqueId: parque,
          latitud: 14.6,
          longitud: -90.5,
          precisionMetros: 5,
        })
      ).statusCode,
    ).toBe(201);

  it("RNF-14 / B5 / C1: la solicitud llega a su admin, y el resultado a quien la pidió, sin datos", async () => {
    const [suyo, delAdmin] = [await abrirComo(equipo.empleado), await abrirComo(equipo.admin)];
    const r = await post("/solicitudes", await crearSesion(su, equipo.empleado), {
      parqueId: parque,
      centroCostoId: equipo.rama,
      inicio: "2026-12-14T18:00:00Z",
      fin: "2026-12-14T20:00:00Z",
      justificacion: "Cierre del evento del sábado",
    });
    const { id } = r.json<{ datos: { id: string } }>().datos;
    await recibe(delAdmin, [aviso("solicitudes", false)]);
    await recibe(suyo, [aviso("solicitudes", true)]);
    expect((await post(`/solicitudes/${id}/aprobar`, await crearSesion(su, equipo.admin), {})).statusCode).toBe(200);
    await recibe(suyo, [aviso("solicitudes", true), aviso("solicitudes", true)]);
    expect(delAdmin.texto()).not.toContain(id);
    expect(delAdmin.texto()).not.toContain(equipo.empleado);
  });

  it("RNF-14 / B6: un cambio de horario le llega a la persona y a sus admins", async () => {
    const [suyo, delAdmin] = [await abrirComo(equipo.empleado), await abrirComo(equipo.admin)];
    const dias = [{ dia: 1, entrada: "08:00", salida: "17:00", toleranciaEntrada: 10, toleranciaSalida: 10 }];
    const r = await app.inject({
      method: "PUT",
      url: `/equipo/${equipo.empleado}/horario`,
      headers: { cookie: await crearSesion(su, equipo.admin) },
      payload: { dias },
    });
    expect(r.statusCode).toBe(200);
    await recibe(suyo, [aviso("horarios", true)]);
    await recibe(delAdmin, [aviso("horarios", false)]);
  });

  it("C7: un cambio en la configuración le llega a toda la empresa, y a nadie más", async () => {
    const ajeno = await crearEquipo(su);
    await Promise.all([equipo.admin, ajeno.admin].map((id) => hacerSuperadmin(su, id)));
    const [suyo, delAdmin, deOtraEmpresa] = [
      await abrirComo(equipo.empleado),
      await abrirComo(equipo.admin),
      await abrirComo(ajeno.admin),
    ];
    const configurar = async (admin: string) =>
      app.inject({
        method: "PATCH",
        url: "/empresa",
        headers: { cookie: await crearSesion(su, admin) },
        payload: { zonaHoraria: "America/Bogota" },
      });
    expect((await configurar(equipo.admin)).statusCode).toBe(200);
    await recibe(suyo, [aviso("empresa", false)]);
    await recibe(delAdmin, [aviso("empresa", false)]);
    // Los avisos salen en orden: si hubiera recibido el anterior, tendría dos.
    await configurar(ajeno.admin);
    await recibe(deOtraEmpresa, [aviso("empresa", false)]);
  });

  it("RP-05: solo se entera quien puede leerlo", async () => {
    const ajeno = await crearEquipo(su);
    const companero = await nuevaPersona("empleado");
    const [deOtraEmpresa, deSuCentro, delAdmin] = [
      await abrirComo(ajeno.admin),
      await abrirComo(companero),
      await abrirComo(equipo.admin),
    ];
    await marcar();
    await recibe(delAdmin, [aviso("jornadas", false)]);
    // Los avisos salen en orden: si hubieran recibido el anterior, estaría antes que este.
    await marcar(companero);
    await recibe(deSuCentro, [aviso("jornadas", true)]);
    await recibe(delAdmin, [aviso("jornadas", false), aviso("jornadas", false)]);
    expect(deOtraEmpresa.avisos()).toEqual([]);
  });

  it("RP-03: cuenta el rol de ahora, no el de cuando se conectó", async () => {
    const delAdmin = await abrirComo(equipo.admin);
    const testigo = await abrirComo(equipo.empleado);
    await su.query("UPDATE perfil SET rol = 'empleado' WHERE id = $1", [equipo.admin]);
    // De ella misma sí: es lo que la lleva a la pantalla que le corresponde ahora.
    await recibe(delAdmin, [aviso("personas", true)]);
    await marcar();
    await recibe(testigo, [aviso("jornadas", true)]);
    expect(delAdmin.avisos()).toEqual([aviso("personas", true)]);
  });

  it("C9 / RP-05: un traslado lo saben la persona y quienes gestionan sus dos centros, también si está de baja", async () => {
    const ajeno = await crearEquipo(su);
    const superadmin = await nuevaPersona("superadmin");
    const [suyo, companero, delAdmin, deOtraEmpresa] = [
      await abrirComo(equipo.empleado),
      await abrirComo(await nuevaPersona("empleado")),
      await abrirComo(equipo.admin),
      await abrirComo(ajeno.admin),
    ];
    const cookie = await crearSesion(su, superadmin);
    const cambiar = (payload: object) =>
      app.inject({ method: "PATCH", url: `/personas/${equipo.empleado}`, headers: { cookie }, payload });
    expect((await cambiar({ activo: false })).statusCode).toBe(200);
    await recibe(suyo, [aviso("personas", true)]);
    await recibe(delAdmin, [aviso("personas", false)]);
    expect((await cambiar({ centroCostoId: equipo.raiz })).statusCode).toBe(200);
    await recibe(suyo, [aviso("personas", true), aviso("personas", true), aviso("personas", true)]);
    await recibe(delAdmin, [aviso("personas", false), aviso("personas", false), aviso("personas", false)]);
    expect([companero, deOtraEmpresa].map((canal) => canal.avisos())).toEqual([[], []]);
    expect(delAdmin.texto()).not.toContain(equipo.empleado);
  });

  it("C6 / RP-05: un cambio en un parque lo saben quienes trabajan en sus centros y quienes los gestionan", async () => {
    const ajeno = await crearEquipo(su);
    const superadmin = await nuevaPersona("superadmin");
    const enLaRaiz = await insertar(
      `WITH c AS (INSERT INTO cuenta (email, nombre) VALUES ($1, 'Raíz') RETURNING id, email)
       INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo)
       SELECT id, $2, $3, 'empleado', email, 'Raíz' FROM c RETURNING id`,
      [`raiz-${randomUUID().slice(0, 8)}@ejemplo.test`, equipo.empresa, equipo.raiz],
    );
    const [deLaRama, deLaRaiz, delAdmin, deOtraEmpresa] = [
      await abrirComo(equipo.empleado),
      await abrirComo(enLaRaiz),
      await abrirComo(equipo.admin),
      await abrirComo(ajeno.admin),
    ];
    const cookie = await crearSesion(su, superadmin);
    const pedir = (method: "PATCH" | "PUT", url: string, payload: object) => app.inject({ method, url, headers: { cookie }, payload });
    expect((await pedir("PATCH", `/empresa/parques/${parque}`, { nombre: "Otro" })).statusCode).toBe(200);
    await recibe(deLaRama, [aviso("parques", false)]);
    await recibe(delAdmin, [aviso("parques", false)]);
    // Al habilitar la raíz se entera su gente, que ya puede marcar allí.
    expect((await pedir("PUT", `/empresa/parques/${parque}/centros/${equipo.raiz}`, { activo: true })).statusCode).toBe(200);
    await recibe(deLaRaiz, [aviso("parques", false)]);
    await recibe(delAdmin, [aviso("parques", false), aviso("parques", false)]);
    expect([deLaRama, deOtraEmpresa].map((canal) => canal.avisos())).toEqual([[aviso("parques", false)], []]);
  });

  it("RN-02 / RP-05: un centro nuevo, renombrado o movido lo sabe toda su empresa, y nadie de otra", async () => {
    const ajeno = await crearEquipo(su);
    const [delEmpleado, delAdmin, deOtraEmpresa] = [
      await abrirComo(equipo.empleado),
      await abrirComo(equipo.admin),
      await abrirComo(ajeno.admin),
    ];
    await su.query("INSERT INTO centro_costo (empresa_id, codigo, nombre, padre_id) VALUES ($1, $2, 'Bodega', $3)", [
      equipo.empresa,
      `CC-${randomUUID().slice(0, 8)}`,
      equipo.raiz,
    ]);
    await recibe(delEmpleado, [aviso("centros", false)]);
    await recibe(delAdmin, [aviso("centros", false)]);
    expect(deOtraEmpresa.avisos()).toEqual([]);
  });

  it("A4 / C2: quien espera el alta, sin perfil, se entera al resolverla; y la bandeja, al llegar", async () => {
    const cuenta = await insertar(
      "INSERT INTO cuenta (email, nombre, email_verificado_en) VALUES ($1, 'Ana', now()) RETURNING id",
      [`alta-${randomUUID().slice(0, 8)}@ejemplo.test`],
    );
    const [suyo, delAdmin] = [await abrirComo(cuenta), await abrirComo(equipo.admin)];
    const alta = await insertar(
      `INSERT INTO registro_pendiente (cuenta_id, empresa_id, email, nombre_completo, puesto)
       SELECT id, $2, email, 'Ana', 'Jardinera' FROM cuenta WHERE id = $1 RETURNING id`,
      [cuenta, equipo.empresa],
    );
    await recibe(delAdmin, [aviso("altas", false)]);
    const r = await post(`/altas/${alta}/aprobar`, await crearSesion(su, equipo.admin), { centroCostoId: equipo.rama });
    expect(r.statusCode).toBe(200);
    // Y además hay una persona nueva en el equipo.
    await recibe(suyo, [aviso("altas", true), aviso("altas", true), aviso("personas", true)]);
    await recibe(delAdmin, [aviso("altas", false), aviso("altas", false), aviso("personas", false)]);
  });

  it("RP-01: exige sesión y acceso; el canal no se guarda ni se retiene en un proxy", async () => {
    expect((await abrir()).estado).toBe(401);
    const canal = await abrirComo(equipo.empleado);
    expect(canal.estado).toBe(200);
    expect(canal.cabeceras.get("content-type")).toMatch(/^text\/event-stream/);
    expect(canal.cabeceras.get("cache-control")).toContain("no-store");
    expect(canal.cabeceras.get("x-accel-buffering")).toBe("no");
    await vi.waitFor(() => expect(canal.texto()).toMatch(/^retry: \d+$/m), ESPERA);
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [equipo.empleado]);
    expect((await abrirComo(equipo.empleado)).estado).toBe(403);
  });

  it("RNF-03: al cerrar la sesión se corta su canal, y los demás siguen", async () => {
    const cookie = await crearSesion(su, equipo.empleado);
    const [cerrado, vivo] = [await abrir(cookie), await abrirComo(equipo.empleado)];
    await app.get(Avisos).pulso();
    await vi.waitFor(() => expect(cerrado.texto()).toContain("event: pulso"), ESPERA);
    expect(cerrado.cortado()).toBe(false);
    await post("/auth/logout", cookie, {});
    await app.get(Avisos).pulso();
    await vi.waitFor(() => expect(cerrado.cortado()).toBe(true), ESPERA);
    await marcar();
    await recibe(vivo, [aviso("jornadas", true)]);
  });

  it("RNF-07: limita los canales por persona cerrando el más antiguo", async () => {
    const primero = await abrirComo(equipo.empleado);
    const segundo = await abrirComo(equipo.empleado);
    const deOtra = await abrirComo(equipo.admin);
    for (let i = 2; i <= CONEXIONES_POR_PERSONA; i += 1) {
      await abrirComo(equipo.empleado);
    }
    await vi.waitFor(() => expect(primero.cortado()).toBe(true), ESPERA);
    expect([segundo.cortado(), deOtra.cortado()]).toEqual([false, false]);
  });

  it("RNF-14: si se corta la escucha en la base de datos, se recupera y pide volver a mirar todo", async () => {
    const canal = await abrirComo(equipo.empleado);
    // Solo la de esta app: los demás archivos de pruebas usan la misma base de datos a la vez.
    const propia = await app.get(Avisos)["escucha"].consultar<{ pid: number }>("SELECT pg_backend_pid() AS pid", []);
    await su.query("SELECT pg_terminate_backend($1)", [propia?.[0]?.pid]);
    await recibe(canal, [aviso("todo", true)]);
    await marcar();
    await recibe(canal, [aviso("todo", true), aviso("jornadas", true)]);
  });

  it("RNF-14: si no se puede saber quién lee un cambio, todos vuelven a mirar, y nadie recibe el tema", async () => {
    const [suyo, ajeno] = [await abrirComo(equipo.empleado), await abrirComo((await crearEquipo(su)).admin)];
    const db = app.get<BaseDatos>(BASE_DATOS);
    const enTransaccion = db.enTransaccion.bind(db);
    // Solo falla la pregunta por esta persona: los otros archivos de pruebas usan la misma base de
    // datos, y sus avisos pueden colarse antes.
    const averia = vi.spyOn(db, "enTransaccion").mockImplementation((usuario, accion) =>
      enTransaccion(usuario, (c) => {
        const query = (sql: string, valores: unknown[]) =>
          valores.includes(equipo.empleado) ? Promise.reject(new Error("sin conexión")) : c.query(sql, valores);
        return accion({ query } as unknown as Consultor);
      }),
    );
    const cambia = (tema: string, persona: string) =>
      su.query("SELECT pg_notify('carrousel_cambios', $1)", [JSON.stringify({ tema, persona, empresa: equipo.empresa })]);
    await cambia("jornadas", randomUUID());
    await alDia();
    await cambia("jornadas", equipo.empleado);
    await alDia();
    averia.mockRestore();
    await cambia("horarios", equipo.empleado);
    await recibe(suyo, [aviso("todo", true), aviso("horarios", true)]);
    await recibe(ajeno, [aviso("todo", true)]);
  });

  it("corta el canal de quien no lee, para no acumular avisos en memoria", async () => {
    const atascada = Object.assign(new EventEmitter(), {
      writableLength: 1_000_000,
      writeHead: vi.fn(),
      write: vi.fn(),
      destroy: vi.fn(),
      end: vi.fn(),
    });
    // Como una respuesta de verdad: al destruirla se cierra, y deja de recibir avisos.
    atascada.destroy.mockImplementation(() => void atascada.emit("close"));
    app.get(Avisos).conectar(equipo.empleado, randomBytes(32), atascada as unknown as ServerResponse);
    await marcar();
    await su.query("UPDATE empresa SET nombre = nombre || ' 2' WHERE id = $1", [equipo.empresa]);
    await alDia();
    expect(atascada.destroy).toHaveBeenCalledOnce();
  });

  it("ignora un mensaje que no entiende y sigue avisando", async () => {
    const canal = await abrirComo(equipo.empleado);
    await su.query("SELECT pg_notify('carrousel_cambios', 'no es json'), pg_notify('carrousel_cambios', '{\"tema\":\"otro\"}')");
    await marcar();
    await recibe(canal, [aviso("jornadas", true)]);
  });

  it("apagar la API no espera a los canales abiertos", async () => {
    const otra = await levantarApp();
    await otra.listen(0, "127.0.0.1");
    const canal = await abrir(await crearSesion(su, equipo.empleado), await otra.getUrl());
    const inicio = Date.now();
    await otra.close();
    expect(Date.now() - inicio).toBeLessThan(3000);
    await vi.waitFor(() => expect(canal.cortado()).toBe(true), ESPERA);
  });

  it("arranca aunque la base de datos no responda: la escucha se reintenta", async () => {
    const sinBase = await levantarApp({ urlBaseDatos: "postgres://nadie:nada@127.0.0.1:9/nada" });
    expect((await sinBase.inject({ method: "GET", url: "/avisos" })).statusCode).toBe(401);
    await sinBase.close();
  });
});
