import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import type { FiltroCumplimiento } from "./esquemas.js";
import { aJornadaConIncidencias, type FilaConIncidencias, type JornadaConIncidencias } from "./jornadas.repositorio.js";

export interface Cumplimiento {
  jornadas: (JornadaConIncidencias & {
    empleado: { id: string; nombre: string };
    programada: { entrada: Date; salida: Date } | null;
    minutosExtra: number;
    /** Se devuelve al ajustarla, para no pisar un cambio que no se vio. */
    version: string;
  })[];
  siguiente: string | null;
}

interface Fila extends FilaConIncidencias {
  empleado_id: string;
  empleado_nombre: string;
  entrada_programada_en: Date | null;
  salida_programada_en: Date | null;
  minutos_extra: number;
  version: string;
  cursor: string;
}

const POR_PAGINA = 50;

/** C4: la vista aplica los permisos de quien consulta (RNF-05). */
@Injectable()
export class CumplimientoRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  async listar(adminId: string, { persona, revisar, antes }: FiltroCumplimiento): Promise<Cumplimiento> {
    const filas = await this.db.enTransaccion(adminId, async (c) => {
      // La empresa ya la limita RLS: aquí va para aprovechar el índice. Se pide una de más para saber si hay otra página.
      const { rows } = await c.query<Fila>(
        `WITH pagina AS MATERIALIZED (
           SELECT * FROM jornada_cumplimiento j
            WHERE j.empresa_id = (SELECT id FROM empresa)
              AND ($1::uuid IS NULL OR j.empleado_id = $1)
              AND (NOT $2 OR NOT j.entrada_dentro_geocerca OR NOT j.salida_dentro_geocerca
                   OR EXISTS (SELECT 1 FROM incidencia i
                               WHERE i.jornada_id = j.id AND i.ajuste_id IS NOT DISTINCT FROM j.ajuste_id))
              AND ($3::uuid IS NULL OR (j.entrada_en, j.id) < ('epoch'::timestamptz + $4::bigint * interval '1 microsecond', $3))
            ORDER BY j.entrada_en DESC, j.id DESC
            LIMIT $5)
         SELECT j.id, j.parque_id, lugar.parque AS parque_nombre, j.entrada_en, j.entrada_dentro_geocerca,
                j.salida_en, j.salida_dentro_geocerca, j.empleado_id, p.nombre_completo AS empleado_nombre,
                j.entrada_programada_en, j.salida_programada_en, j.minutos_extra, j.incidencias,
                j.ajuste_id IS NOT NULL AS ajustada, j.version,
                (extract(epoch FROM j.entrada_en) * 1000000)::bigint || '_' || j.id AS cursor
           FROM pagina j
           JOIN perfil p ON p.id = j.empleado_id
           JOIN app_jornadas_parque(ARRAY(SELECT id FROM pagina)) lugar ON lugar.jornada_id = j.id
          ORDER BY j.entrada_en DESC, j.id DESC`,
        [persona ?? null, revisar === "true", antes?.id ?? null, antes?.micros ?? null, POR_PAGINA + 1],
      );
      return rows;
    });
    const pagina = filas.slice(0, POR_PAGINA);
    return {
      jornadas: pagina.map((fila) => ({
        ...aJornadaConIncidencias(fila),
        empleado: { id: fila.empleado_id, nombre: fila.empleado_nombre },
        programada:
          fila.entrada_programada_en && fila.salida_programada_en
            ? { entrada: fila.entrada_programada_en, salida: fila.salida_programada_en }
            : null,
        minutosExtra: fila.minutos_extra,
        version: fila.version,
      })),
      siguiente: filas.length > POR_PAGINA ? (pagina.at(-1)?.cursor ?? null) : null,
    };
  }
}
