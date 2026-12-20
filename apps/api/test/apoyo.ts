import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import pg from "pg";
import { inject } from "vitest";
import type { Configuracion } from "../src/configuracion/configuracion.js";
import { crearApp, type OpcionesApp } from "../src/crear-app.js";
import { nombreCookieSesion } from "../src/autenticacion/cookie-sesion.js";

/** Las pruebas usan cookies seguras, como en producción. */
export const NOMBRE_COOKIE_SESION = nombreCookieSesion(true);

/** Límite alto por defecto: las pruebas comparten IP; el límite se prueba aparte. */
export async function levantarApp(
  ajustes: Partial<Configuracion> = {},
  opciones: OpcionesApp = {},
): Promise<NestFastifyApplication> {
  const configuracion: Configuracion = {
    urlBaseDatos: inject("urlApp"),
    puerto: 0,
    cookieSegura: true,
    vigenciaSesionHoras: 24,
    limiteAuthPorMinuto: 1000,
    intentosFallidosPorCuenta: 1000,
    proxiesConfiables: 0,
    origenesPermitidos: [],
    // Nadie escucha aquí: por defecto los correos se descartan sin enviarse.
    smtpUrl: "smtp://127.0.0.1:9",
    correoRemitente: "no-responder@carrousel.test",
    urlApp: "https://app.carrousel.test",
    vigenciaRecuperacionMinutos: 60,
    google: null,
    urlAppMovil: null,
    ...ajustes,
  };
  return crearApp(configuracion, { transporteCorreo: { enviar: () => Promise.resolve() }, ...opciones });
}

export async function conectarSuperusuario(): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: inject("urlBaseDatos") });
  await c.connect();
  return c;
}

export const sufijo = (): string => randomUUID().slice(0, 8);

export interface Equipo {
  empresa: string;
  raiz: string;
  rama: string;
  admin: string;
  empleado: string;
}

/** Empresa con raíz → rama, un admin en la raíz y un empleado en la rama. */
export async function crearEquipo(su: pg.Client): Promise<Equipo> {
  const q = async (sql: string, params: unknown[]): Promise<string> => {
    const { rows } = await su.query<{ id: string }>(sql, params);
    return rows[0]?.id ?? "";
  };
  const empresa = await q("INSERT INTO empresa (codigo, nombre) VALUES ($1, 'Empresa API') RETURNING id", [
    `API-${sufijo()}`,
  ]);
  const centro = (padre: string | null) =>
    q("INSERT INTO centro_costo (empresa_id, codigo, nombre, padre_id) VALUES ($1, $2, 'Centro', $3) RETURNING id", [
      empresa,
      `CC-${sufijo()}`,
      padre,
    ]);
  const raiz = await centro(null);
  const rama = await centro(raiz);
  const persona = async (centroId: string, rol: string) => {
    const email = `api-${sufijo()}@ejemplo.test`;
    const cuenta = await q("INSERT INTO cuenta (email, nombre) VALUES ($1, 'Persona API') RETURNING id", [email]);
    return asignarPerfil(su, cuenta, { empresa, centro: centroId, rol, email });
  };
  return { empresa, raiz, rama, admin: await persona(raiz, "admin"), empleado: await persona(rama, "empleado") };
}

/** Fase 5e: gestiona toda su empresa y es el único que la configura. */
export async function hacerSuperadmin(su: pg.Client, personaId: string): Promise<void> {
  await su.query("UPDATE perfil SET rol = 'superadmin' WHERE id = $1", [personaId]);
}

export interface DatosSesion {
  empresaId: string | null;
  rol: string | null;
  centroCostoId: string | null;
  expiraEn?: string;
}

/**
 * Inserta una sesión como lo hará el login (Fase 2) y devuelve la cookie.
 * Los datos de autorización se leen del perfil actual si no se indican.
 */
export async function crearSesion(su: pg.Client, usuarioId: string, datos?: DatosSesion): Promise<string> {
  const token = randomBytes(32);
  const hash = createHash("sha256").update(token).digest();
  const perfil = datos ?? (await datosDelPerfil(su, usuarioId));
  await su.query(
    `INSERT INTO sesion (token_hash, usuario_id, empresa_id, rol, centro_costo_id, creado_en, expira_en)
     VALUES ($1, $2, $3, $4, $5, now() - interval '1 hour', coalesce($6::timestamptz, now() + interval '1 hour'))`,
    [hash, usuarioId, perfil.empresaId, perfil.rol, perfil.centroCostoId, perfil.expiraEn ?? null],
  );
  return `${NOMBRE_COOKIE_SESION}=${token.toString("base64url")}`;
}

async function datosDelPerfil(su: pg.Client, usuarioId: string): Promise<DatosSesion> {
  const { rows } = await su.query<DatosSesion>(
    `SELECT empresa_id AS "empresaId", rol, centro_costo_id AS "centroCostoId" FROM perfil WHERE id = $1`,
    [usuarioId],
  );
  return rows[0] ?? { empresaId: null, rol: null, centroCostoId: null };
}

export interface DatosPerfil {
  empresa: string;
  centro: string;
  rol: string;
  email: string;
}

/** Da un perfil a una cuenta existente, como hará el sistema al invitar o aprobar un alta. */
export async function asignarPerfil(su: pg.Client, cuentaId: string, datos: DatosPerfil): Promise<string> {
  await su.query(
    `INSERT INTO perfil (id, empresa_id, centro_costo_id, rol, email, nombre_completo)
     VALUES ($1, $2, $3, $4, $5, 'Persona API')`,
    [cuentaId, datos.empresa, datos.centro, datos.rol, datos.email],
  );
  return cuentaId;
}
