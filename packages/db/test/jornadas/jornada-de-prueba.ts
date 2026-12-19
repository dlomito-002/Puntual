import type pg from "pg";
import { insertar } from "../apoyo.js";
import type { Escenario } from "../seguridad/escenario.js";

export const CENTRO = { lat: 14.6349, lon: -90.5069 };
/** Guatemala: UTC-6 todo el año. El 14 de diciembre de 2026 es lunes. */
export const lunes = (hora: string) => new Date(`2026-12-14T${hora}-06:00`);
export const martes = (hora: string) => new Date(`2026-12-15T${hora}-06:00`);

/** Turno de lunes de 08:00 a 17:00 con 10 minutos de tolerancia, como lo guarda la entrada. */
const PROGRAMADA = {
  entrada_programada_en: lunes("08:00:00"),
  salida_programada_en: lunes("17:00:00"),
  tolerancia_entrada_min: 10,
  tolerancia_salida_min: 10,
};
export const SIN_HORARIO = {
  entrada_programada_en: null,
  salida_programada_en: null,
  tolerancia_entrada_min: null,
  tolerancia_salida_min: null,
};

/** Jornada abierta de empNorte1, puntual y en su parque. */
export async function abrirJornada(su: pg.Client, { a }: Escenario, cambios: object = {}): Promise<string> {
  const { id } = await insertar(su, "jornada", {
    empresa_id: a.empresa,
    empleado_id: a.perfiles.empNorte1,
    parque_id: a.parques.pqNorte1,
    entrada_en: lunes("08:00:00"),
    entrada_lat: CENTRO.lat,
    entrada_lon: CENTRO.lon,
    entrada_precision_metros: 10,
    entrada_dentro_geocerca: true,
    entrada_parque_lat: CENTRO.lat,
    entrada_parque_lon: CENTRO.lon,
    entrada_parque_radio_metros: 100,
    ...PROGRAMADA,
    ...cambios,
  });
  return id;
}

/** Sin precisión, se cierra sin coordenadas. */
export const cerrarJornada = (su: pg.Client, id: string, salida: Date, precision: number | null = 10, dentro = true) =>
  precision === null
    ? su.query("UPDATE jornada SET salida_en = $2 WHERE id = $1", [id, salida])
    : su.query(
        `UPDATE jornada SET salida_en = $2, salida_lat = $3, salida_lon = $4, salida_precision_metros = $5,
                salida_dentro_geocerca = $6 WHERE id = $1`,
        [id, salida, CENTRO.lat, CENTRO.lon, precision, dentro],
      );
