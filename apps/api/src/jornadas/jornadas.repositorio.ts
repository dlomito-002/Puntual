import { iniciosDePeriodo, type JornadaCerrada, minutosPorPeriodo, type PorPeriodo } from "@carrousel/dominio";
import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { DatosEntrada, DatosSalida } from "./esquemas.js";

export interface Jornada {
  id: string;
  parque: { id: string; nombre: string };
  entradaEn: Date;
  entradaDentro: boolean;
  salidaEn: Date | null;
  salidaDentro: boolean | null;
}

/** RN-18. */
export interface Incidencia {
  tipo: "llegada_tarde" | "salida_temprana" | "parque_distinto" | "gps_impreciso";
  minutos: number | null;
  detalle: string | null;
}
/** `ajustada`: un admin corrigió sus horas (RN-20). */
export type JornadaConIncidencias = Jornada & { incidencias: Incidencia[]; ajustada: boolean };

/** Tarjetas del inicio (B1). */
export interface ResumenJornadas {
  /** Solo jornadas cerradas: la que está en curso va aparte. */
  minutos: PorPeriodo<number>;
  actual: Jornada | null;
  ultimas: JornadaConIncidencias[];
}

const ULTIMAS_JORNADAS = 10;

export interface FilaJornada {
  id: string;
  parque_id: string;
  parque_nombre: string;
  entrada_en: Date;
  entrada_dentro_geocerca: boolean;
  salida_en: Date | null;
  salida_dentro_geocerca: boolean | null;
}
export type FilaConIncidencias = FilaJornada & { incidencias: Incidencia[]; ajustada: boolean };

const COLUMNAS = `id, parque_id, app_jornada_parque(id) AS parque_nombre, entrada_en, entrada_dentro_geocerca,
                  salida_en, salida_dentro_geocerca`;

export const aJornada = (fila: FilaJornada): Jornada => ({
  id: fila.id,
  parque: { id: fila.parque_id, nombre: fila.parque_nombre },
  entradaEn: fila.entrada_en,
  entradaDentro: fila.entrada_dentro_geocerca,
  salidaEn: fila.salida_en,
  salidaDentro: fila.salida_dentro_geocerca,
});

export const aJornadaConIncidencias = (fila: FilaConIncidencias): JornadaConIncidencias => ({
  ...aJornada(fila),
  incidencias: fila.incidencias,
  ajustada: fila.ajustada,
});

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  jornada_persona_activa: () => new ErrorApi(403, "ACCESO_BLOQUEADO"),
  jornada_una_abierta: () => new ErrorApi(409, "JORNADA_ABIERTA"),
  jornada_abierta: () => new ErrorApi(409, "SIN_JORNADA_ABIERTA"),
  jornada_parque_en_alcance: () => new ErrorApi(403, "PARQUE_NO_PERMITIDO"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

/** Ejecuta una función que marca y devuelve la jornada resultante. */
async function marcar(c: Consultor, sql: string, valores: unknown[]): Promise<Jornada> {
  const { rows: marcadas } = await c.query<{ id: string }>(sql, valores);
  const { rows } = await c.query<FilaJornada>(`SELECT ${COLUMNAS} FROM jornada WHERE id = $1`, [marcadas[0]?.id]);
  const [fila] = rows;
  if (!fila) {
    throw new Error("el marcaje no devolvió la jornada");
  }
  return aJornada(fila);
}

const estaCerrada = (jornada: Jornada): jornada is Jornada & JornadaCerrada => jornada.salidaEn !== null;

/** B2: la base de datos decide la persona, la hora, el alcance y la geocerca. */
@Injectable()
export class JornadasRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  entrar(usuarioId: string, { parqueId, latitud, longitud, precisionMetros }: DatosEntrada): Promise<Jornada> {
    return this.db
      .enTransaccion(usuarioId, (c) =>
        marcar(c, "SELECT app_jornada_entrar($1, $2, $3, $4) AS id", [parqueId, latitud, longitud, precisionMetros]),
      )
      .catch(traducir);
  }

  salir(usuarioId: string, { latitud, longitud, precisionMetros }: DatosSalida): Promise<Jornada> {
    return this.db
      .enTransaccion(usuarioId, (c) =>
        marcar(c, "SELECT app_jornada_salir($1, $2, $3) AS id", [latitud, longitud, precisionMetros]),
      )
      .catch(traducir);
  }

  /** La abierta de la propia persona, si la hay (RN-15: como mucho una). */
  abierta(usuarioId: string): Promise<Jornada | null> {
    return this.db.enTransaccion(usuarioId, async (c) => {
      const { rows } = await c.query<FilaJornada>(
        `SELECT ${COLUMNAS} FROM jornada WHERE empleado_id = $1 AND salida_en IS NULL`,
        [usuarioId],
      );
      return rows[0] ? aJornada(rows[0]) : null;
    });
  }

  /** B1 / RN-33: el reloj es el de la base de datos, el mismo que pone la hora a los marcajes. */
  resumen(usuarioId: string): Promise<ResumenJornadas> {
    return this.db.enTransaccion(usuarioId, async (c) => {
      const { rows: empresas } = await c.query<{ zona: string; ahora: Date }>(
        "SELECT zona_horaria AS zona, clock_timestamp() AS ahora FROM empresa",
      );
      const [empresa] = empresas;
      if (!empresa) {
        throw new ErrorApi(403, "ACCESO_BLOQUEADO");
      }
      const { zona, ahora } = empresa;
      const { semana, mes } = iniciosDePeriodo(ahora, zona);
      // Una sola consulta: si la jornada se cierra a la vez, sale abierta o sumada, nunca perdida.
      // Por la salida, no por la entrada: una jornada olvidada pudo empezar mucho antes (RN-16).
      const { rows } = await c.query<FilaConIncidencias>(
        `SELECT ${COLUMNAS}, incidencias, ajuste_id IS NOT NULL AS ajustada FROM jornada_cumplimiento
          WHERE empleado_id = $1
            AND (salida_en IS NULL OR salida_en > $2
                 OR id IN (SELECT id FROM jornada WHERE empleado_id = $1 ORDER BY entrada_en DESC, id LIMIT $3))
          ORDER BY entrada_en DESC, id`,
        [usuarioId, semana < mes ? semana : mes, ULTIMAS_JORNADAS],
      );
      const jornadas = rows.map(aJornada);
      return {
        minutos: minutosPorPeriodo(jornadas.filter(estaCerrada), ahora, zona),
        actual: jornadas.find((jornada) => !estaCerrada(jornada)) ?? null,
        ultimas: rows.slice(0, ULTIMAS_JORNADAS).map(aJornadaConIncidencias),
      };
    });
  }
}
