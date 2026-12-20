import { Controller, Get, Inject, Param } from "@nestjs/common";
import { z } from "zod";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { UsuarioActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import type { CentroHabilitado } from "../parques/parques.controller.js";
import { DetectadasRepositorio, type HorasDetectadas } from "./detectadas.repositorio.js";

/** B4: horas extra detectadas, para solicitarlas con la jornada que las respalda. */
@Controller("jornadas")
export class DetectadasController {
  constructor(@Inject(DetectadasRepositorio) private readonly detectadas: DetectadasRepositorio) {}

  @Get("detectadas")
  listar(@UsuarioActual() usuario: UsuarioAutenticado): Promise<HorasDetectadas[]> {
    return this.detectadas.listar(usuario.id);
  }

  @Get(":id/centros")
  centros(@Param("id") id: string, @UsuarioActual() usuario: UsuarioAutenticado): Promise<CentroHabilitado[]> {
    return this.detectadas.centros(usuario.id, validar(z.uuid(), id));
  }
}
