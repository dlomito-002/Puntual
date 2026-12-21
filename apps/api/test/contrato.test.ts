import { randomUUID } from "node:crypto";
import {
  esquemaAjustes,
  esquemaAltasPendientes,
  esquemaCentros,
  esquemaCentrosHabilitados,
  esquemaCumplimiento,
  esquemaEmpresa,
  esquemaEnlaceCorreo,
  esquemaEquipo,
  esquemaEstado,
  esquemaGoogleDisponible,
  esquemaHorario,
  esquemaHorasDetectadas,
  esquemaInvitaciones,
  esquemaInvitacionRecibida,
  esquemaMiAlta,
  esquemaMiPerfil,
  esquemaJornada,
  esquemaMiSolicitud,
  esquemaParqueEmpresa,
  esquemaParques,
  esquemaParquesEmpresa,
  esquemaPersona,
  esquemaPersonas,
  esquemaPuestos,
  esquemaReporteHoras,
  esquemaResumen,
  esquemaSolicitudes,
  esquemaSolicitudHoras,
  esquemaSolicitudesPendientes,
} from "@carrousel/esquemas";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { MensajeCorreo } from "../src/correo/correo.js";
import { NOMBRE_COOKIE_SESION, conectarSuperusuario, crearEquipo, crearSesion, type Equipo, hacerSuperadmin, levantarApp } from "./apoyo.js";
import { crearJornada, crearParqueDe, el } from "./jornada-de-prueba.js";

const CONTRASENA = "una-clave-larga-1";
const nuevoEmail = (): string => `contrato-${randomUUID().slice(0, 8)}@ejemplo.test`;
const tokenDe = (mensaje: MensajeCorreo | undefined): string => /#token=(\S+)/.exec(mensaje?.texto ?? "")?.[1] ?? "";

describe("RNF-22: las respuestas reales cumplen los esquemas que usa la app", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let correos: MensajeCorreo[] = [];

  beforeAll(async () => {
    app = await levantarApp(
      {},
      {
        transporteCorreo: {
          enviar: (mensaje) => {
            correos = [...correos, mensaje];
            return Promise.resolve();
          },
        },
      },
    );
    su = await conectarSuperusuario();
    equipo = await crearEquipo(su);
  });

  afterAll(async () => {
    await su.end();
    await app.close();
  });

  /** Pide y valida; devuelve los datos ya convertidos. */
  async function pedir<E extends z.ZodType>(
    esquema: E,
    method: "GET" | "POST" | "PUT" | "PATCH",
    url: string,
    { cookie, cuerpo }: { cookie?: string; cuerpo?: object } = {},
  ): Promise<z.infer<E>> {
    const r = await app.inject({
      method,
      url,
      ...(cookie ? { headers: { cookie } } : {}),
      ...(cuerpo ? { payload: cuerpo } : {}),
    });
    const respuesta = r.json<{ ok: boolean; datos: unknown }>();
    expect(respuesta.ok, JSON.stringify(respuesta)).toBe(true);
    return esquema.parse(respuesta.datos);
  }

  async function registrar(): Promise<{ email: string; cookie: string }> {
    const email = nuevoEmail();
    const r = await app.inject({
      method: "POST",
      url: "/auth/registro",
      payload: { email, contrasena: CONTRASENA, nombre: "Ana" },
    });
    expect(esquemaEstado.parse(r.json<{ datos: unknown }>().datos)).toEqual({ estado: "sin_perfil" });
    const valor = r.cookies.find((c) => c.name === NOMBRE_COOKIE_SESION)?.value ?? "";
    return { email, cookie: `${NOMBRE_COOKIE_SESION}=${valor}` };
  }

  it("estado inicial en cada situación (A5)", async () => {
    expect(await pedir(esquemaEstado, "GET", "/auth/estado")).toEqual({ estado: "sin_sesion" });
    const activo = await crearSesion(su, equipo.admin);
    expect(await pedir(esquemaEstado, "GET", "/auth/estado", { cookie: activo })).toEqual({ estado: "activo", rol: "admin" });

    const baja = await crearEquipo(su);
    const inactivo = await crearSesion(su, baja.empleado);
    await su.query("UPDATE perfil SET activo = false WHERE id = $1", [baja.empleado]);
    expect(await pedir(esquemaEstado, "GET", "/auth/estado", { cookie: inactivo })).toEqual({ estado: "perfil_inactivo" });
    const sinEmpresa = await crearSesion(su, baja.admin);
    await su.query("UPDATE empresa SET activa = false WHERE id = $1", [baja.empresa]);
    expect(await pedir(esquemaEstado, "GET", "/auth/estado", { cookie: sinEmpresa })).toEqual({ estado: "empresa_inactiva" });
  });

  it("perfil propio y disponibilidad de Google", async () => {
    const cookie = await crearSesion(su, equipo.empleado);
    const perfil = await pedir(esquemaMiPerfil, "GET", "/yo", { cookie });
    expect(perfil.empresa.id).toBe(equipo.empresa);
    expect(await pedir(esquemaGoogleDisponible, "GET", "/auth/google/disponible")).toEqual({ disponible: false });
  });

  it("alta con código de empresa, desde el registro (A4)", async () => {
    const { email, cookie } = await registrar();
    expect(await pedir(esquemaMiAlta, "GET", "/auth/alta", { cookie })).toEqual({
      email,
      emailVerificado: false,
      solicitud: null,
    });
    expect(await pedir(esquemaEnlaceCorreo, "POST", "/auth/correo/enlace", { cookie })).toEqual({ estado: "enviado" });

    await su.query("UPDATE cuenta SET email_verificado_en = now() WHERE email = $1", [email]);
    const { rows } = await su.query<{ codigo: string }>("SELECT codigo FROM empresa WHERE id = $1", [equipo.empresa]);
    const cuerpo = { codigoEmpresa: rows[0]?.codigo, nombre: "Ana", puesto: "Especialista" };
    const enviada = await pedir(esquemaMiSolicitud, "POST", "/auth/alta", { cookie, cuerpo });
    expect(enviada.creadaEn).toBeInstanceOf(Date);
    expect((await pedir(esquemaMiAlta, "GET", "/auth/alta", { cookie })).solicitud).toEqual(enviada);
  });

  it("invitación recibida y aceptada (C3)", async () => {
    const email = nuevoEmail();
    const r = await app.inject({
      method: "POST",
      url: "/invitaciones",
      headers: { cookie: await crearSesion(su, equipo.admin) },
      payload: { email, nombre: "Luis", rol: "empleado", centroCostoId: equipo.rama },
    });
    expect(r.statusCode).toBe(201);
    const token = tokenDe(correos.find((c) => c.para === email));
    expect(await pedir(esquemaInvitacionRecibida, "POST", "/auth/invitacion/consultar", { cuerpo: { token } })).toMatchObject({
      email,
      requiereContrasena: true,
    });
    expect(
      await pedir(esquemaEstado, "POST", "/auth/invitacion/aceptar", { cuerpo: { token, contrasena: CONTRASENA } }),
    ).toEqual({ estado: "activo", rol: "empleado" });
  });

  it("parques, marcajes y resumen de horas (B1 y B2)", async () => {
    const { rows } = await su.query<{ id: string }>(
      `INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, centro_costo_id)
       VALUES ($1, $2, 'Parque Central', 14.6349, -90.5069, $3) RETURNING id`,
      [equipo.empresa, `PQ-${randomUUID().slice(0, 8)}`, equipo.rama],
    );
    const parqueId = rows[0]?.id;
    const cookie = await crearSesion(su, equipo.empleado);
    const [parque] = await pedir(esquemaParques, "GET", "/parques", { cookie });
    expect(parque).toMatchObject({ id: parqueId, latitud: 14.6349, longitud: -90.5069 });

    const posicion = { latitud: 14.6349, longitud: -90.5069, precisionMetros: 10 };
    const entrada = await pedir(esquemaJornada, "POST", "/jornadas/entrada", { cookie, cuerpo: { parqueId, ...posicion } });
    expect((await pedir(esquemaResumen, "GET", "/jornadas/resumen", { cookie })).actual).toEqual(entrada);
    const salida = await pedir(esquemaJornada, "POST", "/jornadas/salida", { cookie, cuerpo: posicion });
    expect(salida.salidaEn).toBeInstanceOf(Date);
    expect((await pedir(esquemaResumen, "GET", "/jornadas/resumen", { cookie })).ultimas).toEqual([
      { ...salida, incidencias: [], ajustada: false },
    ]);
  });

  it("cumplimiento del equipo (C4)", async () => {
    const propio = await crearEquipo(su);
    const [cookie, admin] = [await crearSesion(su, propio.empleado), await crearSesion(su, propio.admin)];
    const { rows } = await su.query<{ id: string }>(
      `INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, centro_costo_id)
       VALUES ($1, $2, 'Parque Central', 14.6349, -90.5069, $3) RETURNING id`,
      [propio.empresa, `PQ-${randomUUID().slice(0, 8)}`, propio.rama],
    );
    // Con turno todos los días, la jornada lleva horario sea cual sea el día de la prueba.
    await su.query(
      `INSERT INTO horario (empresa_id, empleado_id, dia_semana, hora_entrada, hora_salida)
       SELECT $1, $2, dia, '08:00', '17:00' FROM generate_series(1, 7) dia`,
      [propio.empresa, propio.empleado],
    );
    const posicion = { latitud: 14.6349, longitud: -90.5069, precisionMetros: 500 };
    await pedir(esquemaJornada, "POST", "/jornadas/entrada", { cookie, cuerpo: { parqueId: rows[0]?.id, ...posicion } });
    const { id } = await pedir(esquemaJornada, "POST", "/jornadas/salida", { cookie, cuerpo: posicion });
    const { jornadas, siguiente } = await pedir(esquemaCumplimiento, "GET", "/equipo/jornadas", { cookie: admin });
    expect(siguiente).toBeNull();
    expect(jornadas).toMatchObject([{ id, empleado: { id: propio.empleado }, programada: { entrada: expect.any(Date) } }]);
    expect(jornadas[0]?.incidencias).toContainEqual({
      tipo: "gps_impreciso",
      minutos: null,
      detalle: "entrada 500 m, salida 500 m, máximo 100 m",
    });
  });

  it("ajuste de una jornada y su historial (C4)", async () => {
    const propio = await crearEquipo(su);
    const [cookie, admin] = [await crearSesion(su, propio.empleado), await crearSesion(su, propio.admin)];
    const id = await crearJornada(su, await crearParqueDe(su, propio), el(14, "08:40"), el(14, "17:00"), {
      de: propio,
      programada: [el(14, "08:00"), el(14, "17:00")],
    });
    const leer = async () => (await pedir(esquemaCumplimiento, "GET", "/equipo/jornadas", { cookie: admin })).jornadas[0];
    expect(await leer()).toMatchObject({ id, ajustada: false });
    const cuerpo = { version: (await leer())?.version, entradaEn: el(14, "08:00"), motivo: "Olvidó marcar" };
    await pedir(z.object({ id: z.uuid() }), "POST", `/equipo/jornadas/${id}/ajuste`, { cookie: admin, cuerpo });
    expect(await leer()).toMatchObject({ id, ajustada: true, incidencias: [] });
    const historial = await pedir(esquemaAjustes, "GET", `/jornadas/${id}/ajustes`, { cookie });
    expect(historial).toMatchObject({
      parque: "Parque Central",
      ajustes: [{ motivo: "Olvidó marcar", anterior: { incidencias: [{ tipo: "llegada_tarde", minutos: 40 }] } }],
    });
  });

  it("solicitudes de horas extras y su bandeja (B3, B5 y C1)", async () => {
    const propio = await crearEquipo(su);
    const [cookie, admin] = [await crearSesion(su, propio.empleado), await crearSesion(su, propio.admin)];
    const { rows } = await su.query<{ id: string }>(
      `INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, centro_costo_id)
       VALUES ($1, $2, 'Parque Central', 14.6349, -90.5069, $3) RETURNING id`,
      [propio.empresa, `PQ-${randomUUID().slice(0, 8)}`, propio.rama],
    );
    const parqueId = rows[0]?.id ?? "";
    const centros = await pedir(esquemaCentrosHabilitados, "GET", `/parques/${parqueId}/centros`, { cookie });
    expect(centros).toMatchObject([{ id: propio.rama }]);

    const posicion = { latitud: 14.6349, longitud: -90.5069, precisionMetros: 10 };
    await pedir(esquemaJornada, "POST", "/jornadas/entrada", { cookie, cuerpo: { parqueId, ...posicion } });
    const jornada = await pedir(esquemaJornada, "POST", "/jornadas/salida", { cookie, cuerpo: posicion });
    const cuerpo = {
      parqueId,
      centroCostoId: propio.rama,
      inicio: jornada.entradaEn,
      fin: jornada.salidaEn,
      justificacion: "Cierre del evento del sábado",
    };
    const conJornada = await pedir(esquemaSolicitudHoras, "POST", "/solicitudes", {
      cookie,
      cuerpo: { ...cuerpo, jornadaId: jornada.id },
    });
    const sinJornada = await pedir(esquemaSolicitudHoras, "POST", "/solicitudes", {
      cookie,
      cuerpo: { ...cuerpo, inicio: "2026-12-14T18:00:00Z", fin: "2026-12-14T20:00:00Z" },
    });
    const bandeja = await pedir(esquemaSolicitudesPendientes, "GET", "/solicitudes/pendientes", { cookie: admin });
    expect(bandeja).toMatchObject([
      { id: conJornada.id, empleado: { id: propio.empleado }, jornada },
      { id: sinJornada.id, jornada: null },
    ]);
    await app.inject({
      method: "POST",
      url: `/solicitudes/${conJornada.id}/aprobar`,
      headers: { cookie: admin },
      payload: { comentario: "Gracias" },
    });
    expect(await pedir(esquemaSolicitudes, "GET", "/solicitudes", { cookie })).toMatchObject([
      { id: sinJornada.id, estado: "pendiente", comentario: null },
      { id: conJornada.id, estado: "aprobada", comentario: "Gracias" },
    ]);
    const reporte = await pedir(esquemaReporteHoras, "GET", "/solicitudes/reporte?desde=2026-12-14&hasta=9999-12-31", {
      cookie: admin,
    });
    expect(reporte).toMatchObject([
      { id: conJornada.id, estado: "aprobada", empleado: { id: propio.empleado }, revisor: "Persona API" },
      { id: sinJornada.id, estado: "pendiente", centro: { id: propio.rama }, revisor: null },
    ]);
  });

  it("horas extra detectadas (B4)", async () => {
    const propio = await crearEquipo(su);
    const cookie = await crearSesion(su, propio.empleado);
    const hace = (minutos: number) => new Date(Date.now() - minutos * 60_000).toISOString();
    const [entrada, programada, salida] = [hace(600), hace(120), hace(60)];
    const id = await crearJornada(su, await crearParqueDe(su, propio), entrada, salida, { de: propio, programada: [entrada, programada] });
    expect(await pedir(esquemaHorasDetectadas, "GET", "/jornadas/detectadas", { cookie })).toMatchObject([
      { id, parque: { nombre: "Parque Central" }, entradaEn: new Date(entrada), inicio: new Date(programada), fin: new Date(salida) },
    ]);
    expect(await pedir(esquemaCentrosHabilitados, "GET", `/jornadas/${id}/centros`, { cookie })).toMatchObject([{ id: propio.rama }]);
  });

  it("equipo y horarios (B6, C4 y C5)", async () => {
    const propio = await crearEquipo(su);
    const [cookie, admin] = [await crearSesion(su, propio.empleado), await crearSesion(su, propio.admin)];
    const dias = [{ dia: 1, entrada: "22:00", salida: "06:00", toleranciaEntrada: 0, toleranciaSalida: 15 }];
    const url = `/equipo/${propio.empleado}/horario`;
    expect(await pedir(esquemaHorario, "PUT", url, { cookie: admin, cuerpo: { dias } })).toEqual(dias);
    expect(await pedir(esquemaHorario, "GET", url, { cookie: admin })).toEqual(dias);
    expect(await pedir(esquemaHorario, "GET", "/horario", { cookie })).toEqual(dias);
    expect((await pedir(esquemaEquipo, "GET", "/equipo", { cookie: admin })).find(({ id }) => id === propio.empleado)).toMatchObject({
      diasConHorario: 1,
    });
  });

  it("configuración de la empresa (C7)", async () => {
    const propio = await crearEquipo(su);
    await hacerSuperadmin(su, propio.admin);
    const cookie = await crearSesion(su, propio.admin);
    const cuerpo = { zonaHoraria: "America/Bogota", precisionGpsMaxima: 50 };
    expect(await pedir(esquemaEmpresa, "PATCH", "/empresa", { cookie, cuerpo })).toEqual(cuerpo);
    expect(await pedir(esquemaEmpresa, "GET", "/empresa", { cookie })).toEqual(cuerpo);
  });

  it("personas de la empresa (C9)", async () => {
    const propio = await crearEquipo(su);
    await hacerSuperadmin(su, propio.admin);
    const cookie = await crearSesion(su, propio.admin);
    const cuerpo = { rol: "admin", centroCostoId: propio.raiz, activo: false };
    const cambiada = await pedir(esquemaPersona, "PATCH", `/personas/${propio.empleado}`, { cookie, cuerpo });
    expect(cambiada).toMatchObject({ rol: "admin", activo: false, jornadaAbierta: false });
    expect(await pedir(esquemaPersonas, "GET", "/personas", { cookie })).toContainEqual(cambiada);
  });

  it("parques de la empresa (C6)", async () => {
    const propio = await crearEquipo(su);
    await hacerSuperadmin(su, propio.admin);
    const cookie = await crearSesion(su, propio.admin);
    const cuerpo = {
      codigo: `PQ-${randomUUID().slice(0, 8)}`,
      nombre: "Norte",
      latitud: 14.6,
      longitud: -90.5,
      radioMetros: 120,
      centroCostoId: propio.rama,
    };
    const { id } = await pedir(esquemaParqueEmpresa, "POST", "/empresa/parques", { cookie, cuerpo });
    await pedir(esquemaParqueEmpresa, "PATCH", `/empresa/parques/${id}`, { cookie, cuerpo: { direccion: "Zona 1" } });
    const url = `/empresa/parques/${id}/centros/${propio.raiz}`;
    const habilitado = await pedir(esquemaParqueEmpresa, "PUT", url, { cookie, cuerpo: { activo: true } });
    expect(habilitado).toMatchObject({ direccion: "Zona 1", centros: [{ principal: true }, { principal: false, activo: true }] });
    expect(await pedir(esquemaParquesEmpresa, "GET", "/empresa/parques", { cookie })).toEqual([habilitado]);
  });

  it("bandejas y selectores del admin (C2 y C3)", async () => {
    const propio = await crearEquipo(su);
    const cookie = await crearSesion(su, propio.admin);
    const solicitante = await registrar();
    await su.query("UPDATE cuenta SET email_verificado_en = now() WHERE email = $1", [solicitante.email]);
    const { rows } = await su.query<{ codigo: string }>("SELECT codigo FROM empresa WHERE id = $1", [propio.empresa]);
    await pedir(esquemaMiSolicitud, "POST", "/auth/alta", {
      cookie: solicitante.cookie,
      cuerpo: { codigoEmpresa: rows[0]?.codigo, nombre: "Ana", puesto: "Jardinera" },
    });
    expect(await pedir(esquemaAltasPendientes, "GET", "/altas", { cookie })).toMatchObject([
      { email: solicitante.email, nombre: "Ana", puesto: "Jardinera" },
    ]);

    const invitada = { email: nuevoEmail(), nombre: "Luis", rol: "admin", centroCostoId: propio.rama };
    await app.inject({ method: "POST", url: "/invitaciones", headers: { cookie }, payload: invitada });
    expect(await pedir(esquemaInvitaciones, "GET", "/invitaciones", { cookie })).toMatchObject([{ ...invitada, caducada: false }]);

    expect((await pedir(esquemaCentros, "GET", "/centros", { cookie })).map(({ id, padreId }) => [id, padreId])).toEqual([
      [propio.raiz, null],
      [propio.rama, propio.raiz],
    ]);
    await su.query("INSERT INTO puesto (empresa_id, nombre) VALUES ($1, 'Supervisor')", [propio.empresa]);
    expect(await pedir(esquemaPuestos, "GET", "/puestos", { cookie })).toMatchObject([{ nombre: "Supervisor" }]);
  });
});
