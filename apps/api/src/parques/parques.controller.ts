import { Controller, Get, Inject } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { UsuarioActual } from "../autenticacion/decoradores.js";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";

export interface ParqueParaMarcar {
  id: string;
  nombre: string;
  latitud: number;
  longitud: number;
  radioMetros: number;
}

/** Parques donde la persona puede entrar (RN-17): activos y de su alcance (RLS). La geocerca es para el mapa. */
@Controller("parques")
export class ParquesController {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  @Get()
  listar(@UsuarioActual() usuario: UsuarioAutenticado): Promise<ParqueParaMarcar[]> {
    return this.db.enTransaccion(usuario.id, async (c) => {
      const { rows } = await c.query<ParqueParaMarcar>(
        `SELECT id, nombre, latitud::float8 AS latitud, longitud::float8 AS longitud, radio_metros AS "radioMetros"
           FROM parque WHERE activo ORDER BY nombre, id`,
      );
      return rows;
    });
  }
}
