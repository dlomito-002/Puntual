import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectarSuperusuario, crearEquipo, crearSesion, type Equipo, hacerSuperadmin, levantarApp } from "./apoyo.js";
import { CENTRO, crearParqueDe } from "./jornada-de-prueba.js";

interface CentroDelParque {
  id: string;
  principal: boolean;
  activo: boolean;
}
interface ParqueDeLaEmpresa {
  id: string;
  codigo: string;
  nombre: string;
  direccion: string | null;
  latitud: number;
  longitud: number;
  radioMetros: number;
  activo: boolean;
  centros: CentroDelParque[];
}
type Metodo = "GET" | "POST" | "PATCH" | "PUT";

describe("Parques de la empresa, solo para el super admin (C6)", () => {
  let app: NestFastifyApplication;
  let su: pg.Client;
  let equipo: Equipo;
  let superadmin: string;
  let parque: string;

  beforeAll(async () => {
    app = await levantarApp();
    su = await conectarSuperusuario();
  });
  beforeEach(async () => {
    equipo = await crearEquipo(su);
    await hacerSuperadmin(su, equipo.admin);
    superadmin = await crearSesion(su, equipo.admin);
    parque = await crearParqueDe(su, equipo);
  });
  afterAll(async () => {
    await su.end();
    await app.close();
  });

  const pedir = async <D = ParqueDeLaEmpresa>(method: Metodo, url: string, payload?: object, cookie = superadmin) => {
    const r = await app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
    const { datos, error } = r.json<{ datos?: D; error?: { codigo: string } }>();
    return { estado: r.statusCode, datos, codigo: error?.codigo };
  };
  const listar = async (cookie = superadmin) => (await pedir<ParqueDeLaEmpresa[]>("GET", "/empresa/parques", undefined, cookie)).datos ?? [];
  const nuevo = (datos: object = {}) => ({
    codigo: `PQ-${randomUUID().slice(0, 8)}`,
    nombre: "Parque Las Flores",
    direccion: "Calzada Roosevelt 12",
    latitud: 14.61,
    longitud: -90.55,
    radioMetros: 150,
    centroCostoId: equipo.raiz,
    ...datos,
  });
  const crear = (datos: object = nuevo(), cookie = superadmin) => pedir("POST", "/empresa/parques", datos, cookie);
  const editar = (cambios: object, id = parque, cookie = superadmin) => pedir("PATCH", `/empresa/parques/${id}`, cambios, cookie);
  const habilitar = (centro: string, activo: boolean, id = parque, cookie = superadmin) =>
    pedir("PUT", `/empresa/parques/${id}/centros/${centro}`, { activo }, cookie);

  it("el super admin ve todos los parques de su empresa, también los desactivados, con sus centros; y ninguno de otra", async () => {
    const ajeno = await crearEquipo(su);
    await crearParqueDe(su, ajeno);
    await su.query("UPDATE parque SET activo = false, direccion = 'Zona 4' WHERE id = $1", [parque]);
    const parques = await listar();
    expect(parques).toEqual([
      {
        id: parque,
        codigo: expect.any(String) as string,
        nombre: "Parque Central",
        direccion: "Zona 4",
        latitud: CENTRO.lat,
        longitud: CENTRO.lon,
        radioMetros: 100,
        activo: false,
        centros: [{ id: equipo.rama, codigo: expect.any(String) as string, nombre: "Centro", principal: true, activo: true }],
      },
    ]);
  });

  it("crea un parque con su geocerca, y su centro principal queda habilitado (RN-06)", async () => {
    const datos = nuevo({ codigo: "  PQ-FLORES " });
    const { estado, datos: creado } = await crear(datos);
    expect(estado).toBe(201);
    expect(creado).toMatchObject({
      codigo: "PQ-FLORES",
      nombre: "Parque Las Flores",
      direccion: "Calzada Roosevelt 12",
      latitud: 14.61,
      longitud: -90.55,
      radioMetros: 150,
      activo: true,
      centros: [{ id: equipo.raiz, principal: true, activo: true }],
    });
    expect((await listar()).map(({ id }) => id)).toContain(creado?.id);
    expect((await crear(nuevo({ direccion: undefined }))).datos).toMatchObject({ direccion: null });
  });

  it("el código no se repite en la empresa, sin distinguir mayúsculas", async () => {
    await crear(nuevo({ codigo: "PQ-CENTRAL" }));
    expect(await crear(nuevo({ codigo: "pq-central" }))).toMatchObject({ estado: 409, codigo: "PARQUE_CODIGO_REPETIDO" });
    const { rows } = await su.query<{ codigo: string }>("SELECT codigo FROM parque WHERE id = $1", [parque]);
    expect(await editar({ codigo: rows[0]?.codigo.toLowerCase() }, (await crear()).datos?.id)).toMatchObject({
      estado: 409,
      codigo: "PARQUE_CODIGO_REPETIDO",
    });
  });

  it.each<[string, object]>([
    ["una latitud fuera de rango", { latitud: 90.5 }],
    ["una longitud fuera de rango", { longitud: -181 }],
    ["un radio de 0 m", { radioMetros: 0 }],
    ["un radio de más de 10 km", { radioMetros: 10_001 }],
    ["un radio con decimales", { radioMetros: 100.5 }],
    ["un nombre en blanco", { nombre: "   " }],
    ["un código con caracteres de control", { codigo: "PQ\u0007" }],
    ["un campo que no existe", { empresaId: randomUUID() }],
    ["sin centro", { centroCostoId: undefined }],
    ["sin ubicación", { latitud: undefined }],
  ])("rechaza %s antes de llegar a la base de datos", async (_caso, cambios) => {
    expect(await crear(nuevo(cambios))).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
    // Al editar, lo que falta se queda como está.
    if (!Object.values(cambios).includes(undefined)) {
      expect(await editar(cambios)).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
    }
  });

  it("edita lo que se envía, una dirección vacía borra la que había, y desactivar no lo borra", async () => {
    await editar({ direccion: "Zona 4" });
    expect((await editar({ radioMetros: 300 })).datos).toMatchObject({ direccion: "Zona 4", radioMetros: 300 });
    const { datos } = await editar({ nombre: "Central renovado", direccion: "", activo: false });
    expect(datos).toMatchObject({ id: parque, nombre: "Central renovado", direccion: null, radioMetros: 300, activo: false });
    expect((await listar()).find(({ id }) => id === parque)).toEqual(datos);
  });

  it("RN-17: un parque desactivado ya no se ofrece para entrar", async () => {
    const empleado = await crearSesion(su, equipo.empleado);
    const paraMarcar = async () => (await pedir<{ id: string }[]>("GET", "/parques", undefined, empleado)).datos?.map(({ id }) => id);
    expect(await paraMarcar()).toEqual([parque]);
    await editar({ activo: false });
    expect(await paraMarcar()).toEqual([]);
  });

  it("RN-06: cambiar el centro principal deja el anterior desactivado, sin borrarlo", async () => {
    const { datos } = await editar({ centroCostoId: equipo.raiz });
    expect(datos?.centros).toEqual([
      expect.objectContaining({ id: equipo.raiz, principal: true, activo: true }),
      expect.objectContaining({ id: equipo.rama, principal: false, activo: false }),
    ]);
  });

  it("C6: añade un centro adicional, lo desactiva y lo vuelve a activar; el principal, no", async () => {
    expect((await habilitar(equipo.raiz, true)).datos?.centros).toEqual([
      expect.objectContaining({ id: equipo.rama, principal: true, activo: true }),
      expect.objectContaining({ id: equipo.raiz, principal: false, activo: true }),
    ]);
    expect((await habilitar(equipo.raiz, false)).datos?.centros).toContainEqual(
      expect.objectContaining({ id: equipo.raiz, activo: false }),
    );
    expect(await habilitar(equipo.rama, false)).toMatchObject({ estado: 409, codigo: "CENTRO_PRINCIPAL" });
    expect(await pedir("PUT", `/empresa/parques/${parque}/centros/${equipo.raiz}`, { activo: "si" })).toMatchObject({
      estado: 400,
      codigo: "SOLICITUD_INVALIDA",
    });
  });

  it("RN-01: ni parques ni centros de otra empresa, que se tratan como si no existieran", async () => {
    const ajeno = await crearEquipo(su);
    const suyo = await crearParqueDe(su, ajeno);
    for (const id of [suyo, randomUUID()]) {
      expect(await editar({ activo: false }, id)).toMatchObject({ estado: 404, codigo: "NO_ENCONTRADO" });
      expect(await habilitar(equipo.raiz, true, id)).toMatchObject({ estado: 404, codigo: "NO_ENCONTRADO" });
    }
    expect(await crear(nuevo({ centroCostoId: ajeno.raiz }))).toMatchObject({ estado: 403, codigo: "CENTRO_NO_PERMITIDO" });
    expect(await editar({ centroCostoId: ajeno.raiz })).toMatchObject({ estado: 403, codigo: "CENTRO_NO_PERMITIDO" });
    expect(await habilitar(ajeno.raiz, true)).toMatchObject({ estado: 403, codigo: "CENTRO_NO_PERMITIDO" });
    expect(await editar({}, "no-es-un-id")).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
    expect(await habilitar("no-es-un-id", true)).toMatchObject({ estado: 400, codigo: "SOLICITUD_INVALIDA" });
  });

  it("RP-01: ni un admin, ni el de la raíz, ni un empleado", async () => {
    const otro = await crearEquipo(su);
    for (const persona of [otro.admin, otro.empleado]) {
      const cookie = await crearSesion(su, persona);
      const suyo = await crearParqueDe(su, otro);
      expect(await pedir("GET", "/empresa/parques", undefined, cookie)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
      expect(await crear(nuevo({ centroCostoId: otro.raiz }), cookie)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
      expect(await editar({ nombre: "Otro" }, suyo, cookie)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
      expect(await habilitar(otro.raiz, true, suyo, cookie)).toMatchObject({ estado: 403, codigo: "SIN_PERMISO" });
    }
  });

  it("RP-03: si deja de ser super admin, su sesión ya no vale para gestionar parques", async () => {
    await su.query("UPDATE perfil SET rol = 'admin' WHERE id = $1", [equipo.admin]);
    expect(await editar({ nombre: "Otro" })).toMatchObject({ estado: 401, codigo: "SESION_OBSOLETA" });
  });
});
