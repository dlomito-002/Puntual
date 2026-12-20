import { Body, Controller, Get, Inject, Patch } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { SuperadminActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { type ConfiguracionEmpresa, EmpresaRepositorio } from "./empresa.repositorio.js";
import { esquemaConfigurarEmpresa } from "./esquemas.js";

/** C7: zona horaria y umbral de precisión del GPS de la empresa. */
@Controller("empresa")
export class EmpresaController {
  constructor(@Inject(EmpresaRepositorio) private readonly empresa: EmpresaRepositorio) {}

  @Get()
  consultar(@SuperadminActual() superadmin: UsuarioAutenticado): Promise<ConfiguracionEmpresa> {
    return this.empresa.consultar(superadmin.id);
  }

  @Patch()
  configurar(@Body() cuerpo: unknown, @SuperadminActual() superadmin: UsuarioAutenticado): Promise<ConfiguracionEmpresa> {
    return this.empresa.configurar(superadmin.id, validar(esquemaConfigurarEmpresa, cuerpo));
  }
}
