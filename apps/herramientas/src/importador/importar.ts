import pg from "pg";
import type { FilaCentro } from "./csv.js";
import { type CentroExistente, type Paso, type Plan, planificar } from "./plan.js";

export interface Empresa {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly activa: boolean;
}

export type ResultadoImportacion =
  | { readonly ok: true; readonly empresa: Empresa; readonly plan: Plan; readonly aplicado: boolean }
  | { readonly ok: false; readonly errores: readonly string[] };

type Preparado = { readonly ok: true; readonly empresa: Empresa; readonly plan: Plan; readonly existentes: readonly CentroExistente[] } | { readonly ok: false; readonly errores: readonly string[] };

const fallo = (error: string): Preparado => ({ ok: false, errores: [error] });

/** Dos cargas a la vez de la misma empresa van de una en una: la segunda planifica sobre lo que dejó la primera. */
export const BLOQUEO_POR_EMPRESA = "SELECT pg_advisory_xact_lock(hashtextextended('carrousel:importar-centros:' || $1::text, 0))";
const clave = (codigo: string): string => codigo.toLowerCase();

/** El RLS está forzado también para el dueño de las tablas: solo escribe quien lo salta. */
async function exigirQueSalteRls(cliente: pg.ClientBase): Promise<string | null> {
  const { rows } = await cliente.query<{ usuario: string; salta: boolean }>(
    "SELECT current_user AS usuario, rolsuper OR rolbypassrls AS salta FROM pg_roles WHERE rolname = current_user",
  );
  const yo = rows[0];
  return yo?.salta ? null : `El usuario ${yo?.usuario ?? "actual"} no salta el RLS: usa el de las migraciones, dueño de las tablas.`;
}

async function preparar(cliente: pg.ClientBase, codigoEmpresa: string, filas: readonly FilaCentro[]): Promise<Preparado> {
  const sinPermiso = await exigirQueSalteRls(cliente);
  if (sinPermiso) {
    return fallo(sinPermiso);
  }
  const { rows: empresas } = await cliente.query<Empresa>(
    "SELECT id, codigo::text, nombre::text, activa FROM empresa WHERE codigo = $1",
    [codigoEmpresa],
  );
  const empresa = empresas[0];
  if (!empresa) {
    return fallo(`No hay ninguna empresa con el código ${codigoEmpresa}.`);
  }
  await cliente.query(BLOQUEO_POR_EMPRESA, [empresa.id]);
  const { rows: existentes } = await cliente.query<CentroExistente>(
    `SELECT c.id, c.codigo::text, c.nombre::text, p.codigo::text AS padre
       FROM centro_costo c LEFT JOIN centro_costo p ON p.id = c.padre_id
      WHERE c.empresa_id = $1
      ORDER BY c.codigo`,
    [empresa.id],
  );
  const planificado = planificar(filas, existentes);
  return planificado.ok ? { ok: true, empresa, plan: planificado.plan, existentes } : planificado;
}

/** Los pasos ya vienen ordenados: el padre de cada uno está en su sitio antes de llegar a él. */
async function aplicarPasos(cliente: pg.ClientBase, empresa: Empresa, pasos: readonly Paso[], existentes: readonly CentroExistente[]): Promise<void> {
  const ids = new Map(existentes.map((centro) => [clave(centro.codigo), centro.id]));
  const porCodigo = new Map(existentes.map((centro) => [clave(centro.codigo), centro]));
  const idDe = (codigo: string | null): string | null => (codigo === null ? null : (ids.get(clave(codigo)) ?? null));
  for (const paso of pasos) {
    if (paso.tipo === "crear") {
      const { rows } = await cliente.query<{ id: string }>(
        "INSERT INTO centro_costo (empresa_id, codigo, nombre, padre_id) VALUES ($1, $2, $3, $4) RETURNING id",
        [empresa.id, paso.codigo, paso.nombre, idDe(paso.padre)],
      );
      ids.set(clave(paso.codigo), rows[0]?.id ?? "");
      continue;
    }
    const actual = porCodigo.get(clave(paso.codigo));
    await cliente.query("UPDATE centro_costo SET nombre = $2, padre_id = $3 WHERE id = $1", [
      paso.id,
      paso.nombre?.despues ?? actual?.nombre,
      idDe(paso.padre ? paso.padre.despues : (actual?.padre ?? null)),
    ]);
  }
}

/**
 * Si la conexión se cortó, el ROLLBACK también falla, pero Postgres ya deshizo la transacción:
 * el error que hay que contar es el primero.
 */
async function deshacer(cliente: pg.ClientBase): Promise<void> {
  try {
    await cliente.query("ROLLBACK");
  } catch {
    // Ver arriba: sin conexión no queda nada que deshacer.
  }
}

/**
 * Carga los centros del archivo en la empresa, en una sola transacción. Sin `aplicar`, lo ensaya
 * entero (también lo que comprueba la base de datos) y lo deshace.
 */
export async function importarCentros(
  cliente: pg.ClientBase,
  codigoEmpresa: string,
  filas: readonly FilaCentro[],
  { aplicar }: { readonly aplicar: boolean },
): Promise<ResultadoImportacion> {
  await cliente.query("BEGIN");
  try {
    const preparado = await preparar(cliente, codigoEmpresa, filas);
    if (!preparado.ok) {
      await cliente.query("ROLLBACK");
      return preparado;
    }
    await aplicarPasos(cliente, preparado.empresa, preparado.plan.pasos, preparado.existentes);
    await cliente.query(aplicar ? "COMMIT" : "ROLLBACK");
    return { ok: true, empresa: preparado.empresa, plan: preparado.plan, aplicado: aplicar };
  } catch (error) {
    await deshacer(cliente);
    if (error instanceof pg.DatabaseError) {
      return { ok: false, errores: [`La base de datos lo rechazó: ${error.message}`] };
    }
    throw error;
  }
}
