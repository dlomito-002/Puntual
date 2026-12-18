import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { type AltaPendiente, AltasRepositorio } from "./altas.repositorio.js";
import { esquemaAprobar, esquemaIdAlta, esquemaRechazar } from "./esquemas.js";

/** C2: bandeja de altas pendientes del admin. */
@Controller("altas")
export class AltasController {
  constructor(@Inject(AltasRepositorio) private readonly altas: AltasRepositorio) {}

  @Get()
  pendientes(@AdminActual() admin: UsuarioAutenticado): Promise<AltaPendiente[]> {
    return this.altas.pendientes(admin.id);
  }

  /** Crea el perfil, siempre como empleado (RN-11). */
  @Post(":id/aprobar")
  @HttpCode(200)
  async aprobar(
    @Param("id") id: string,
    @Body() cuerpo: unknown,
    @AdminActual() admin: UsuarioAutenticado,
  ): Promise<{ aprobada: true }> {
    await this.altas.aprobar(admin.id, validar(esquemaIdAlta, id), validar(esquemaAprobar, cuerpo));
    return { aprobada: true };
  }

  @Post(":id/rechazar")
  @HttpCode(200)
  async rechazar(
    @Param("id") id: string,
    @Body() cuerpo: unknown,
    @AdminActual() admin: UsuarioAutenticado,
  ): Promise<{ rechazada: true }> {
    await this.altas.rechazar(admin.id, validar(esquemaIdAlta, id), validar(esquemaRechazar, cuerpo).motivo);
    return { rechazada: true };
  }
}
