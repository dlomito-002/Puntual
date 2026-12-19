import { Logger } from "@nestjs/common";
import pg from "pg";

const CANAL = "carrousel_cambios";
/** Para reconocerla en pg_stat_activity. */
const NOMBRE_CONEXION = "carrousel-avisos";
const REINTENTO_MS = 2_000;
/** Si la conexión muere sin avisar, la consulta de cada pulso lo descubre en este tiempo. */
const ESPERA_MAXIMA_MS = 10_000;

interface Oyente {
  alCambiar: (mensaje: string) => void;
  /** La escucha estuvo caída: pudieron perderse cambios. */
  alRecuperar: () => void;
}

/**
 * Conexión propia de Postgres, fuera del pool, que escucha los cambios (LISTEN).
 * Si se cae, se vuelve a conectar sola. Con un proxy de conexiones delante
 * (PgBouncer) necesita el modo sesión.
 */
export class EscuchaCambios {
  private readonly registro = new Logger(EscuchaCambios.name);
  private cliente: pg.Client | null = null;
  private reintento: NodeJS.Timeout | undefined;
  private caida = false;
  private detenida = false;

  constructor(
    private readonly urlBaseDatos: string,
    private readonly oyente: Oyente,
  ) {}

  /** Nunca rechaza: sin base de datos, la API arranca y la escucha sigue intentándolo. */
  async iniciar(): Promise<void> {
    const cliente = new pg.Client({
      connectionString: this.urlBaseDatos,
      application_name: NOMBRE_CONEXION,
      keepAlive: true,
      connectionTimeoutMillis: ESPERA_MAXIMA_MS,
      query_timeout: ESPERA_MAXIMA_MS,
    });
    this.cliente = cliente;
    cliente.on("notification", ({ payload }) => this.oyente.alCambiar(payload ?? ""));
    cliente.on("error", () => this.perder(cliente));
    cliente.on("end", () => this.perder(cliente));
    try {
      await cliente.connect();
      await cliente.query(`LISTEN ${CANAL}`);
    } catch {
      this.perder(cliente);
      return;
    }
    if (this.caida) {
      this.caida = false;
      this.oyente.alRecuperar();
    }
  }

  /** Consulta por la misma conexión, para comprobar de paso que sigue viva. Null si no lo está. */
  async consultar<T extends pg.QueryResultRow>(sql: string, valores: unknown[]): Promise<T[] | null> {
    const { cliente } = this;
    if (!cliente) {
      return null;
    }
    try {
      return (await cliente.query<T>(sql, valores)).rows;
    } catch {
      this.perder(cliente);
      return null;
    }
  }

  async detener(): Promise<void> {
    this.detenida = true;
    clearTimeout(this.reintento);
    await this.cliente?.end();
  }

  private perder(cliente: pg.Client): void {
    // Una caída da varios avisos (error, end, consulta fallida): cuenta el primero.
    if (this.detenida || this.cliente !== cliente) {
      return;
    }
    this.cliente = null;
    this.caida = true;
    this.registro.warn("Se perdió la escucha de cambios; se reintenta");
    cliente.end().catch(() => undefined);
    this.reintento = setTimeout(() => void this.iniciar(), REINTENTO_MS);
  }
}
