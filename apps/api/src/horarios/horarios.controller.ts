import { Body, Controller, Get, Inject, Param, Put } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual, UsuarioActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { esquemaGuardarHorario, esquemaIdPersona, type Turno } from "./esquemas.js";
import { HorariosRepositorio } from "./horarios.repositorio.js";

/** Horario semanal: el propio (B6) y los del equipo (C5). */
@Controller()
export class HorariosController {
  constructor(@Inject(HorariosRepositorio) private readonly horarios: HorariosRepositorio) {}

  @Get("horario")
  mio(@UsuarioActual() usuario: UsuarioAutenticado): Promise<Turno[]> {
    return this.horarios.mio(usuario.id);
  }

  @Get("equipo/:id/horario")
  deLaPersona(@Param("id") id: string, @AdminActual() admin: UsuarioAutenticado): Promise<Turno[]> {
    return this.horarios.deLaPersona(admin.id, validar(esquemaIdPersona, id));
  }

  @Put("equipo/:id/horario")
  guardar(@Param("id") id: string, @Body() cuerpo: unknown, @AdminActual() admin: UsuarioAutenticado): Promise<Turno[]> {
    const { dias } = validar(esquemaGuardarHorario, cuerpo);
    return this.horarios.guardar(admin.id, validar(esquemaIdPersona, id), dias);
  }
}
