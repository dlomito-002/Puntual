import { Controller, Get, Inject } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual } from "../autenticacion/decoradores.js";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";

export interface PersonaDelEquipo {
  id: string;
  nombre: string;
  centro: { id: string; codigo: string; nombre: string };
  diasConHorario: number;
}

/** C4: personas activas del subárbol del admin, también el propio admin (RLS). */
@Controller("equipo")
export class EquipoController {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  @Get()
  listar(@AdminActual() admin: UsuarioAutenticado): Promise<PersonaDelEquipo[]> {
    return this.db.enTransaccion(admin.id, async (c) => {
      const { rows } = await c.query<PersonaDelEquipo>(
        `SELECT p.id, p.nombre_completo AS nombre,
                json_build_object('id', cc.id, 'codigo', cc.codigo, 'nombre', cc.nombre) AS centro,
                coalesce(h.dias, 0)::int AS "diasConHorario"
           FROM perfil p
           JOIN centro_costo cc ON cc.id = p.centro_costo_id
           LEFT JOIN (SELECT empleado_id, count(*) AS dias FROM horario WHERE activo GROUP BY empleado_id) h ON h.empleado_id = p.id
          WHERE p.activo
          ORDER BY p.nombre_completo, p.id`,
      );
      return rows;
    });
  }
}
