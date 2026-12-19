import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { Turno } from "./esquemas.js";

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  horario_solo_admin: () => new ErrorApi(403, "SIN_PERMISO"),
  // El mismo error que si no existiera.
  horario_persona_en_alcance: () => new ErrorApi(404, "NO_ENCONTRADO"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

async function leer(c: Consultor, personaId: string): Promise<Turno[]> {
  const { rows } = await c.query<Turno>(
    `SELECT dia_semana AS dia, to_char(hora_entrada, 'HH24:MI') AS entrada, to_char(hora_salida, 'HH24:MI') AS salida,
            tolerancia_entrada_min AS "toleranciaEntrada", tolerancia_salida_min AS "toleranciaSalida"
       FROM horario WHERE empleado_id = $1 AND activo ORDER BY dia_semana`,
    [personaId],
  );
  return rows;
}

/** La base de datos decide quién ve y quién cambia cada horario. */
@Injectable()
export class HorariosRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  /** B6. */
  mio(usuarioId: string): Promise<Turno[]> {
    return this.db.enTransaccion(usuarioId, (c) => leer(c, usuarioId));
  }

  /** C5. */
  deLaPersona(adminId: string, personaId: string): Promise<Turno[]> {
    return this.db.enTransaccion(adminId, async (c) => {
      // Sin esto, «no existe» y «no tiene horario» darían lo mismo.
      const { rowCount } = await c.query("SELECT 1 FROM perfil WHERE id = $1", [personaId]);
      if (!rowCount) {
        throw new ErrorApi(404, "NO_ENCONTRADO");
      }
      return leer(c, personaId);
    });
  }

  guardar(adminId: string, personaId: string, dias: readonly Turno[]): Promise<Turno[]> {
    return this.db
      .enTransaccion(adminId, async (c) => {
        await c.query("SELECT app_horario_guardar($1, $2::jsonb)", [personaId, JSON.stringify(dias)]);
        return leer(c, personaId);
      })
      .catch(traducir);
  }
}
