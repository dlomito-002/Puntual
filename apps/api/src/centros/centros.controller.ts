import { Controller, Get, Inject } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual } from "../autenticacion/decoradores.js";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";

export interface CentroDeCosto {
  id: string;
  codigo: string;
  nombre: string;
  padreId: string | null;
}

/** Árbol de centros que gestiona un admin, para los selectores (C3). */
@Controller("centros")
export class CentrosController {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  /** De la raíz de su alcance hacia abajo: cada padre va antes que sus hijos. */
  @Get()
  listar(@AdminActual() admin: UsuarioAutenticado): Promise<CentroDeCosto[]> {
    return this.db.enTransaccion(admin.id, async (c) => {
      const { rows } = await c.query<CentroDeCosto>(
        `SELECT id, codigo, nombre, padre_id AS "padreId" FROM centro_costo
          WHERE app_centro_en_subarbol(id) ORDER BY nlevel(ruta), nombre, id`,
      );
      return rows;
    });
  }
}
