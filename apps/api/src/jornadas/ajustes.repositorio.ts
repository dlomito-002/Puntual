import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { DatosAjuste } from "./esquemas.js";
import type { Incidencia } from "./jornadas.repositorio.js";

/** Del más reciente al más antiguo. `anterior` lleva las incidencias que tenía la jornada antes del ajuste. */
export interface HistorialAjustes {
  empleado: string;
  parque: string;
  ajustes: {
    id: string;
    motivo: string;
    autor: string;
    creadoEn: Date;
    anterior: { entradaEn: Date; salidaEn: Date | null; incidencias: Incidencia[] };
    nueva: { entradaEn: Date; salidaEn: Date | null };
  }[];
}

interface FilaAjuste {
  id: string;
  motivo: string;
  autor: string;
  creado_en: Date;
  entrada_en_anterior: Date;
  salida_en_anterior: Date | null;
  entrada_en_nueva: Date;
  salida_en_nueva: Date | null;
  incidencias_anteriores: Incidencia[];
}

const aAjuste = (fila: FilaAjuste): HistorialAjustes["ajustes"][number] => ({
  id: fila.id,
  motivo: fila.motivo,
  autor: fila.autor,
  creadoEn: fila.creado_en,
  anterior: {
    entradaEn: fila.entrada_en_anterior,
    salidaEn: fila.salida_en_anterior,
    incidencias: fila.incidencias_anteriores,
  },
  nueva: { entradaEn: fila.entrada_en_nueva, salidaEn: fila.salida_en_nueva },
});

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  ajuste_solo_admin: () => new ErrorApi(403, "SIN_PERMISO"),
  // El mismo error que si no existiera.
  ajuste_jornada_en_alcance: () => new ErrorApi(404, "NO_ENCONTRADO"),
  ajuste_version: () => new ErrorApi(409, "JORNADA_CAMBIADA"),
  ajuste_solapado: () => new ErrorApi(409, "JORNADA_SOLAPADA"),
  ajuste_cambia_algo: () => new ErrorApi(400, "AJUSTE_SIN_CAMBIOS"),
  ajuste_rango: () => new ErrorApi(400, "SALIDA_ANTERIOR"),
  ajuste_futuro: () => new ErrorApi(400, "HORA_FUTURA"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

/** RN-20: la base de datos decide quién ajusta, qué vale y qué queda escrito. */
@Injectable()
export class AjustesRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  ajustar(adminId: string, jornadaId: string, { version, entradaEn, salidaEn, motivo }: DatosAjuste): Promise<{ id: string }> {
    return this.db
      .enTransaccion(adminId, async (c) => {
        const { rows } = await c.query<{ id: string }>("SELECT app_jornada_ajustar($1, $2, $3, $4, $5) AS id", [
          jornadaId,
          version,
          entradaEn ?? null,
          salidaEn ?? null,
          motivo,
        ]);
        const [ajuste] = rows;
        if (!ajuste) {
          throw new Error("el ajuste no devolvió su id");
        }
        return ajuste;
      })
      .catch(traducir);
  }

  historial(usuarioId: string, jornadaId: string): Promise<HistorialAjustes> {
    return this.db.enTransaccion(usuarioId, async (c) => {
      const { rows: jornadas } = await c.query<{ empleado: string; parque: string }>(
        `SELECT p.nombre_completo AS empleado, app_jornada_parque(j.id) AS parque
           FROM jornada j JOIN perfil p ON p.id = j.empleado_id
          WHERE j.id = $1`,
        [jornadaId],
      );
      const [jornada] = jornadas;
      if (!jornada) {
        throw new ErrorApi(404, "NO_ENCONTRADO");
      }
      const { rows } = await c.query<FilaAjuste>("SELECT * FROM app_jornada_ajustes($1)", [jornadaId]);
      return { ...jornada, ajustes: rows.map(aAjuste) };
    });
  }
}
