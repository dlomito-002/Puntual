import { Body, Controller, Get, Inject, Patch } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { type ConfiguracionEmpresa, EmpresaRepositorio } from "./empresa.repositorio.js";
import { esquemaConfigurarEmpresa } from "./esquemas.js";

/** C7: zona horaria y umbral de precisión del GPS de la empresa del admin. */
@Controller("empresa")
export class EmpresaController {
  constructor(@Inject(EmpresaRepositorio) private readonly empresa: EmpresaRepositorio) {}

  @Get()
  consultar(@AdminActual() admin: UsuarioAutenticado): Promise<ConfiguracionEmpresa> {
    return this.empresa.consultar(admin.id);
  }

  @Patch()
  configurar(@Body() cuerpo: unknown, @AdminActual() admin: UsuarioAutenticado): Promise<ConfiguracionEmpresa> {
    return this.empresa.configurar(admin.id, validar(esquemaConfigurarEmpresa, cuerpo));
  }
}
