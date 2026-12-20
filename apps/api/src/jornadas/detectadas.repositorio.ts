import { detectarHorasExtra, inicioDeteccion, type SolicitudViva } from "@carrousel/dominio";
import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import type { CentroHabilitado } from "../parques/parques.controller.js";

export interface HorasDetectadas {
  id: string;
  parque: { id: string; nombre: string };
  entradaEn: Date;
  salidaEn: Date;
  inicio: Date;
  fin: Date;
}

interface Fila {
  id: string;
  parqueId: string;
  parque: string;
  entradaEn: Date;
  salidaEn: Date;
  minutosExtra: number;
}

/** B4: horas extra de la propia persona que aún no ha solicitado. Qué se propone lo decide el dominio (RN-32). */
@Injectable()
export class DetectadasRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  listar(usuarioId: string): Promise<HorasDetectadas[]> {
    const ahora = new Date();
    return this.db.enTransaccion(usuarioId, async (c) => {
      // Las suyas, también para un admin, que por RLS ve además las de su equipo.
      const { rows: jornadas } = await c.query<Fila>(
        `SELECT id, parque_id AS "parqueId", app_jornada_parque(id) AS parque, entrada_en AS "entradaEn",
                salida_en AS "salidaEn", minutos_extra AS "minutosExtra"
           FROM jornada_cumplimiento WHERE empleado_id = $1 AND salida_en >= $2 ORDER BY entrada_en`,
        [usuarioId, inicioDeteccion(ahora)],
      );
      const [primera] = jornadas;
      if (!primera) {
        return [];
      }
      // Las que se cruzan con esas jornadas, y las ligadas a ellas: un ajuste posterior pudo dejarlas fuera.
      const { rows: vivas } = await c.query<SolicitudViva>(
        `SELECT jornada_id AS "jornadaId", inicio, fin FROM solicitud_horas_extras
          WHERE empleado_id = $1 AND estado IN ('pendiente', 'aprobada')
            AND (fin > $2 OR jornada_id = ANY ($3))`,
        [usuarioId, primera.entradaEn, jornadas.map(({ id }) => id)],
      );
      return detectarHorasExtra(jornadas, vivas, ahora).map(({ id, parqueId, parque, entradaEn, salidaEn, inicio, fin }) => ({
        id,
        parque: { id: parqueId, nombre: parque },
        entradaEn,
        salidaEn,
        inicio,
        fin,
      }));
    });
  }

  /** RN-23: los centros a los que puede imputarlas. De una jornada ajena, ninguno. */
  centros(usuarioId: string, jornadaId: string): Promise<CentroHabilitado[]> {
    return this.db.enTransaccion(usuarioId, async (c) => {
      const { rows } = await c.query<CentroHabilitado>("SELECT id, codigo, nombre FROM app_jornada_centros($1)", [jornadaId]);
      return rows;
    });
  }
}
