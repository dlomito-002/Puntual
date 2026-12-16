import pg from "pg";

/** Tiempo máximo de una consulta (RNF-07: acotar esperas). */
const LIMITE_CONSULTA_MS = 10_000;

export const BASE_DATOS = Symbol("BASE_DATOS");

export type Consultor = Pick<pg.PoolClient, "query">;

/**
 * Acceso a Postgres como el rol de la aplicación (sujeto a RLS).
 * Toda operación corre en una transacción con la identidad de la petición:
 * la base de datos deriva empresa, rol y alcance del perfil vigente.
 */
export class BaseDatos {
  private readonly pool: pg.Pool;

  constructor(urlBaseDatos: string) {
    this.pool = new pg.Pool({ connectionString: urlBaseDatos, statement_timeout: LIMITE_CONSULTA_MS });
  }

  async enTransaccion<T>(usuarioId: string | null, accion: (c: Consultor) => Promise<T>): Promise<T> {
    const cliente = await this.pool.connect();
    try {
      await cliente.query("BEGIN");
      if (usuarioId) {
        await cliente.query("SELECT set_config('app.usuario_id', $1, true)", [usuarioId]);
      }
      const resultado = await accion(cliente);
      await cliente.query("COMMIT");
      return resultado;
    } catch (error: unknown) {
      await cliente.query("ROLLBACK");
      throw error;
    } finally {
      cliente.release();
    }
  }

  async cerrar(): Promise<void> {
    await this.pool.end();
  }
}
