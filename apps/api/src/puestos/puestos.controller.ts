import { Controller, Get, Inject } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual } from "../autenticacion/decoradores.js";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";

export interface Puesto {
  id: string;
  nombre: string;
}

/** Puestos activos de la empresa (RLS), para el selector al aprobar un alta (C2). */
@Controller("puestos")
export class PuestosController {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  @Get()
  listar(@AdminActual() admin: UsuarioAutenticado): Promise<Puesto[]> {
    return this.db.enTransaccion(admin.id, async (c) => {
      const { rows } = await c.query<Puesto>("SELECT id, nombre FROM puesto WHERE activo ORDER BY nombre, id");
      return rows;
    });
  }
}
