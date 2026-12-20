import type pg from "pg";
import { type Equipo, sufijo } from "./apoyo.js";

export const CENTRO = { lat: 14.6349, lon: -90.5069 };
/** Guatemala: UTC-6. El 14 de diciembre de 2026 es lunes. */
export const el = (dia: number, hora: string) => `2026-12-${String(dia).padStart(2, "0")}T${hora}:00-06:00`;
export const iso = (instante: string) => new Date(instante).toISOString();

export async function crearParqueDe(su: pg.Client, { empresa, rama }: Equipo): Promise<string> {
  const { rows } = await su.query<{ id: string }>(
    `INSERT INTO parque (empresa_id, centro_costo_id, codigo, nombre, latitud, longitud)
     VALUES ($1, $2, $3, 'Parque Central', $4, $5) RETURNING id`,
    [empresa, rama, `PQ-${sufijo()}`, CENTRO.lat, CENTRO.lon],
  );
  return rows[0]?.id as string;
}

export interface OpcionesJornada {
  de?: Equipo;
  persona?: string;
  programada?: [string, string] | null;
  precision?: number;
  dentro?: boolean;
  salidaDentro?: boolean;
}

/** Jornada ya cerrada, o abierta si no hay salida. El trigger genera sus incidencias. */
export async function crearJornada(
  su: pg.Client,
  parque: string,
  entrada: string,
  salida: string | null,
  { de, persona = de.empleado, programada = null, precision = 5, dentro = true, salidaDentro = true }: OpcionesJornada & { de: Equipo },
): Promise<string> {
  const { rows } = await su.query<{ id: string }>(
    `INSERT INTO jornada (empresa_id, empleado_id, parque_id, entrada_en, entrada_lat, entrada_lon,
                          entrada_precision_metros, entrada_dentro_geocerca,
                          entrada_parque_lat, entrada_parque_lon, entrada_parque_radio_metros,
                          entrada_programada_en, salida_programada_en, tolerancia_entrada_min, tolerancia_salida_min,
                          salida_en, salida_lat, salida_lon, salida_precision_metros, salida_dentro_geocerca)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $5, $6, 100, $9, $10, t, t, $11, s.lat, s.lon, s.precision, s.dentro
       FROM (SELECT CASE WHEN $9::timestamptz IS NULL THEN NULL ELSE 10 END AS t) tolerancia
       LEFT JOIN (SELECT $5::numeric AS lat, $6::numeric AS lon, 5 AS precision, $12::boolean AS dentro) s ON $11::timestamptz IS NOT NULL
     RETURNING id`,
    [de.empresa, persona, parque, entrada, CENTRO.lat, CENTRO.lon, precision, dentro, programada?.[0], programada?.[1], salida, salidaDentro],
  );
  return rows[0]?.id as string;
}
