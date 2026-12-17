import { randomUUID } from "node:crypto";
import pg from "pg";
import { inject } from "vitest";

/** Conexión al Postgres del arnés (superusuario; RLS llega en la Fase 1b). */
export async function conectar(): Promise<pg.Client> {
  const cliente = new pg.Client({ connectionString: inject("urlBaseDatos") });
  await cliente.connect();
  return cliente;
}

/** Conexión como el rol de la aplicación (sujeto a RLS y a permisos). */
export async function conectarComoApp(): Promise<pg.Client> {
  const cliente = new pg.Client({ connectionString: inject("urlApp") });
  await cliente.connect();
  return cliente;
}

/**
 * Ejecuta `accion` en una transacción de la app con la identidad dada, como hará la API
 * en cada petición. Siempre hace ROLLBACK: las pruebas de permisos no dejan rastro.
 */
export async function comoUsuario<T>(
  app: pg.Client,
  usuarioId: string | null,
  accion: (c: pg.Client) => Promise<T>,
): Promise<T> {
  await app.query("BEGIN");
  try {
    if (usuarioId) {
      await app.query("SELECT set_config('app.usuario_id', $1, true)", [usuarioId]);
    }
    return await accion(app);
  } finally {
    await app.query("ROLLBACK");
  }
}

/** Como `comoUsuario`, pero confirma la transacción si `accion` termina bien. */
export async function comoUsuarioConfirmando<T>(
  app: pg.Client,
  usuarioId: string | null,
  accion: (c: pg.Client) => Promise<T>,
): Promise<T> {
  await app.query("BEGIN");
  try {
    if (usuarioId) {
      await app.query("SELECT set_config('app.usuario_id', $1, true)", [usuarioId]);
    }
    const resultado = await accion(app);
    await app.query("COMMIT");
    return resultado;
  } catch (error) {
    await app.query("ROLLBACK");
    throw error;
  }
}

/** Ids visibles de una tabla para la identidad dada. */
export async function idsVisibles(app: pg.Client, usuarioId: string | null, consulta: string): Promise<string[]> {
  return comoUsuario(app, usuarioId, async (c) => {
    const { rows } = await c.query<{ id: string }>(consulta);
    return rows.map((r) => r.id).sort();
  });
}

export const sufijo = (): string => randomUUID().slice(0, 8);

type Fila = Record<string, unknown>;

/** INSERT parametrizado; los nombres de tabla y columna vienen solo del código de prueba. */
export async function insertar<T extends Fila = { id: string }>(
  c: pg.Client,
  tabla: string,
  fila: Fila,
  retorno = "id",
): Promise<T> {
  const columnas = Object.keys(fila);
  const marcadores = columnas.map((_, i) => `$${i + 1}`);
  const { rows } = await c.query<T>(
    `INSERT INTO ${tabla} (${columnas.join(", ")}) VALUES (${marcadores.join(", ")}) RETURNING ${retorno}`,
    Object.values(fila),
  );
  const [primera] = rows;
  if (!primera) {
    throw new Error(`insertar: ${tabla} no devolvió filas`);
  }
  return primera;
}

export const crearEmpresa = (c: pg.Client, datos: Fila = {}) =>
  insertar(c, "empresa", { codigo: `EMP-${sufijo()}`, nombre: "Empresa de prueba", ...datos });

export const crearCentro = (c: pg.Client, empresaId: string, padreId: string | null = null, datos: Fila = {}) =>
  insertar<{ id: string; ruta: string }>(
    c,
    "centro_costo",
    { empresa_id: empresaId, codigo: `CC-${sufijo()}`, nombre: "Centro", padre_id: padreId, ...datos },
    "id, ruta::text AS ruta",
  );

export const crearPuesto = (c: pg.Client, empresaId: string, datos: Fila = {}) =>
  insertar(c, "puesto", { empresa_id: empresaId, nombre: `Puesto ${sufijo()}`, ...datos });

/** Cuenta de acceso sin perfil (A2). */
export const crearCuenta = (c: pg.Client, datos: Fila = {}) =>
  insertar(c, "cuenta", { email: `cuenta-${sufijo()}@ejemplo.test`, nombre: "Cuenta de prueba", ...datos });

/** Perfil con su cuenta: perfil.id es la identidad de la cuenta. */
export async function crearPerfil(c: pg.Client, empresaId: string, centroId: string, datos: Fila = {}) {
  const email = (datos.email as string | undefined) ?? `persona-${sufijo()}@ejemplo.test`;
  const id = (datos.id as string | undefined) ?? (await crearCuenta(c, { email })).id;
  return insertar(c, "perfil", {
    id,
    empresa_id: empresaId,
    centro_costo_id: centroId,
    rol: "empleado",
    email,
    nombre_completo: "Persona de prueba",
    ...datos,
  });
}

export const crearParque = (c: pg.Client, empresaId: string, centroId: string, datos: Fila = {}) =>
  insertar(c, "parque", {
    empresa_id: empresaId,
    centro_costo_id: centroId,
    codigo: `PQ-${sufijo()}`,
    nombre: "Parque",
    latitud: 14.6349,
    longitud: -90.5069,
    ...datos,
  });

export async function rutaDe(c: pg.Client, centroId: string): Promise<string> {
  const { rows } = await c.query<{ ruta: string }>("SELECT ruta::text AS ruta FROM centro_costo WHERE id = $1", [
    centroId,
  ]);
  return rows[0]?.ruta ?? "";
}

/** Etiqueta ltree de un centro: su id sin guiones. */
export const etiqueta = (id: string): string => id.replaceAll("-", "_");
