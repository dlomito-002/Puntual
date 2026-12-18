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

interface FilaJornada {
  id: string;
  parque_id: string;
  parque_nombre: string;
  entrada_en: Date;
  entrada_dentro_geocerca: boolean;
  salida_en: Date | null;
  salida_dentro_geocerca: boolean | null;
}

const COLUMNAS = `id, parque_id, app_jornada_parque(id) AS parque_nombre, entrada_en, entrada_dentro_geocerca,
                  salida_en, salida_dentro_geocerca`;

const aJornada = (fila: FilaJornada): Jornada => ({
  id: fila.id,
  parque: { id: fila.parque_id, nombre: fila.parque_nombre },
  entradaEn: fila.entrada_en,
  entradaDentro: fila.entrada_dentro_geocerca,
  salidaEn: fila.salida_en,
  salidaDentro: fila.salida_dentro_geocerca,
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
}
