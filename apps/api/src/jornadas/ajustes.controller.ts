import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual, UsuarioActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { AjustesRepositorio, type HistorialAjustes } from "./ajustes.repositorio.js";
import { esquemaAjustar, esquemaIdJornada } from "./esquemas.js";

/** C4: corregir las horas de una jornada del equipo, y el historial que queda. */
@Controller()
export class AjustesController {
  constructor(@Inject(AjustesRepositorio) private readonly ajustes: AjustesRepositorio) {}

  @Post("equipo/jornadas/:id/ajuste")
  @HttpCode(201)
  ajustar(@Param("id") id: string, @Body() cuerpo: unknown, @AdminActual() admin: UsuarioAutenticado): Promise<{ id: string }> {
    return this.ajustes.ajustar(admin.id, validar(esquemaIdJornada, id), validar(esquemaAjustar, cuerpo));
  }

  /** Lo ve también la propia persona. */
  @Get("jornadas/:id/ajustes")
  historial(@Param("id") id: string, @UsuarioActual() usuario: UsuarioAutenticado): Promise<HistorialAjustes> {
    return this.ajustes.historial(usuario.id, validar(esquemaIdJornada, id));
  }
}
