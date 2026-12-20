import { Controller, Get, Inject, Query } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { esquemaPeriodo } from "./esquemas.js";
import { type HorasDelReporte, ReporteRepositorio } from "./reporte.repositorio.js";

/** C8: las horas extras del equipo en un periodo. Los totales y el CSV los calcula el dominio (RNF-20). */
@Controller("solicitudes/reporte")
export class ReporteController {
  constructor(@Inject(ReporteRepositorio) private readonly reporte: ReporteRepositorio) {}

  @Get()
  listar(@Query() periodo: unknown, @AdminActual() admin: UsuarioAutenticado): Promise<HorasDelReporte[]> {
    return this.reporte.listar(admin.id, validar(esquemaPeriodo, periodo));
  }
}
