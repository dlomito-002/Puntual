import { Controller, Get, Inject, Query } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { type Cumplimiento, CumplimientoRepositorio } from "./cumplimiento.repositorio.js";
import { esquemaFiltroCumplimiento } from "./esquemas.js";

/** C4: las jornadas del equipo, con su horario y sus incidencias. */
@Controller("equipo/jornadas")
export class CumplimientoController {
  constructor(@Inject(CumplimientoRepositorio) private readonly cumplimiento: CumplimientoRepositorio) {}

  @Get()
  listar(@Query() filtro: unknown, @AdminActual() admin: UsuarioAutenticado): Promise<Cumplimiento> {
    return this.cumplimiento.listar(admin.id, validar(esquemaFiltroCumplimiento, filtro));
  }
}
