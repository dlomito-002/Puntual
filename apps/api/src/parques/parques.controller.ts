import { Controller, Get, Inject, Param } from "@nestjs/common";
import { z } from "zod";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { UsuarioActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";

export interface ParqueParaMarcar {
  id: string;
  nombre: string;
  latitud: number;
  longitud: number;
  radioMetros: number;
}

export interface CentroHabilitado {
  id: string;
  codigo: string;
  nombre: string;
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

  /** Centros a los que se pueden imputar horas en ese lugar (RN-23). Fuera del alcance, ninguno (RLS). */
  @Get(":id/centros")
  centros(@Param("id") id: string, @UsuarioActual() usuario: UsuarioAutenticado): Promise<CentroHabilitado[]> {
    const parqueId = validar(z.uuid(), id);
    return this.db.enTransaccion(usuario.id, async (c) => {
      const { rows } = await c.query<CentroHabilitado>(
        `SELECT c.id, c.codigo, c.nombre FROM parque_centro pc JOIN centro_costo c ON c.id = pc.centro_costo_id
          WHERE pc.parque_id = $1 AND pc.activo ORDER BY pc.principal DESC, c.nombre, c.id`,
        [parqueId],
      );
      return rows;
    });
  }
}
