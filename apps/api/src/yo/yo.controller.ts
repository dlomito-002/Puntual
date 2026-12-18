import { Controller, Get, Inject } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { UsuarioActual } from "../autenticacion/decoradores.js";
import { type MiPerfil, YoRepositorio } from "./yo.repositorio.js";

@Controller("yo")
export class YoController {
  constructor(@Inject(YoRepositorio) private readonly yo: YoRepositorio) {}

  @Get()
  obtener(@UsuarioActual() usuario: UsuarioAutenticado): Promise<MiPerfil> {
    return this.yo.obtener(usuario.id);
  }
}
