import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import { ErrorApi } from "../comun/error-api.js";
import type { Rol } from "../autenticacion/decidir-acceso.js";

export interface MiPerfil {
  id: string;
  email: string;
  nombreCompleto: string;
  rol: Rol;
  centroCostoId: string;
  empresa: { id: string; nombre: string; zonaHoraria: string };
  /** RN-28: nadie revisa sus propias horas extras. Si no hay otro admin que las vea, quedarían pendientes para siempre. */
  tieneRevisor: boolean;
}

interface FilaMiPerfil {
  id: string;
  email: string;
  nombre_completo: string;
  rol: Rol;
  centro_costo_id: string;
  empresa_id: string;
  empresa_nombre: string;
  zona_horaria: string;
  tiene_revisor: boolean;
}

@Injectable()
export class YoRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  /** Lee el perfil propio a través de RLS (A6). */
  async obtener(usuarioId: string): Promise<MiPerfil> {
    const fila = await this.db.enTransaccion(usuarioId, async (c) => {
      const { rows } = await c.query<FilaMiPerfil>(
        `SELECT p.id, p.email, p.nombre_completo, p.rol, p.centro_costo_id,
                e.id AS empresa_id, e.nombre AS empresa_nombre, e.zona_horaria,
                EXISTS (SELECT 1 FROM app_lectores_de_persona(p.id) AS lector WHERE lector <> p.id) AS tiene_revisor
           FROM perfil p JOIN empresa e ON e.id = p.empresa_id
          WHERE p.id = $1`,
        [usuarioId],
      );
      return rows[0];
    });
    if (!fila) {
      throw new ErrorApi(403, "ACCESO_BLOQUEADO");
    }
    return {
      id: fila.id,
      email: fila.email,
      nombreCompleto: fila.nombre_completo,
      rol: fila.rol,
      centroCostoId: fila.centro_costo_id,
      empresa: { id: fila.empresa_id, nombre: fila.empresa_nombre, zonaHoraria: fila.zona_horaria },
      tieneRevisor: fila.tiene_revisor,
    };
  }
}
