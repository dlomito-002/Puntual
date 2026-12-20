import { Body, Controller, Get, Inject, Param, Patch } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { SuperadminActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { esquemaCambiarPersona, esquemaIdPersona } from "./esquemas.js";
import { type Persona, PersonasRepositorio } from "./personas.repositorio.js";

/** C9: rol, centro y acceso de las personas de la empresa. */
@Controller("personas")
export class PersonasController {
  constructor(@Inject(PersonasRepositorio) private readonly personas: PersonasRepositorio) {}

  @Get()
  listar(@SuperadminActual() superadmin: UsuarioAutenticado): Promise<Persona[]> {
    return this.personas.listar(superadmin.id);
  }

  @Patch(":id")
  cambiar(@Param("id") id: string, @Body() cuerpo: unknown, @SuperadminActual() superadmin: UsuarioAutenticado): Promise<Persona> {
    return this.personas.cambiar(superadmin.id, validar(esquemaIdPersona, id), validar(esquemaCambiarPersona, cuerpo));
  }
}
