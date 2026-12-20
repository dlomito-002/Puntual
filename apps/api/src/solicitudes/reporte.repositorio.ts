import type { Periodo } from "@carrousel/dominio";
import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import { ErrorApi } from "../comun/error-api.js";
import type { Lugar, Solicitud } from "./solicitudes.repositorio.js";

/** Solicitudes que caben en un reporte. Con más hay que acortar el periodo: cortarlas daría totales falsos. */
export const REPORTE_MAXIMO = 5000;

export interface HorasDelReporte extends Lugar, Pick<Solicitud, "id" | "estado" | "inicio" | "fin"> {
  empleado: { id: string; nombre: string };
  /** Null si nadie la ha revisado. */
  revisor: string | null;
}

/**
 * C8: cada solicitud cuenta en el día en que empieza, en la zona de la empresa (RN-33).
 * Se compara la fecha local, no el instante de la medianoche: al atrasar la hora hay
 * zonas en las que se repite, y Postgres se queda con la segunda (RNF-15).
 */
@Injectable()
export class ReporteRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  async listar(adminId: string, { desde, hasta }: Periodo): Promise<HorasDelReporte[]> {
    const filas = await this.db.enTransaccion(adminId, async (c) => {
      // La empresa ya la limita RLS: aquí va para aprovechar el índice. Se pide una de más para saber si caben.
      const { rows } = await c.query<HorasDelReporte>(
        `WITH s AS MATERIALIZED (
           SELECT * FROM solicitud_horas_extras
            WHERE empresa_id = (SELECT id FROM empresa)
              AND (inicio AT TIME ZONE (SELECT zona_horaria FROM empresa))::date BETWEEN $1 AND $2
              -- Con margen para cualquier huso: solo acota lo que se lee del índice.
              AND inicio >= ($1::date - 1)::timestamp AT TIME ZONE 'UTC'
              AND inicio < ($2::date + 2)::timestamp AT TIME ZONE 'UTC'
            LIMIT $3),
         ids AS MATERIALIZED (SELECT array_agg(id) AS lista FROM s),
         -- Aparte, para que RLS compruebe a cada persona una vez y no en cada solicitud.
         persona AS MATERIALIZED (
           SELECT id, nombre_completo FROM perfil WHERE id IN (SELECT empleado_id FROM s))
         SELECT s.id, s.estado, s.inicio, s.fin, r.revisor,
                jsonb_build_object('id', p.id, 'nombre', p.nombre_completo) AS empleado,
                jsonb_build_object('id', s.parque_id, 'nombre', l.parque) AS parque,
                jsonb_build_object('id', s.centro_costo_id, 'codigo', l.centro_codigo, 'nombre', l.centro) AS centro
           FROM s
           JOIN persona p ON p.id = s.empleado_id
           JOIN app_solicitudes_lugar((SELECT lista FROM ids)) l ON l.solicitud_id = s.id
           LEFT JOIN app_solicitudes_revisor((SELECT lista FROM ids)) r ON r.solicitud_id = s.id
          ORDER BY s.inicio DESC, s.id`,
        [desde, hasta, REPORTE_MAXIMO + 1],
      );
      return rows;
    });
    if (filas.length > REPORTE_MAXIMO) {
      throw new ErrorApi(400, "REPORTE_DEMASIADO_GRANDE");
    }
    return filas;
  }
}
