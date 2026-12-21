import type { ParqueDeLaEmpresa } from "@carrousel/esquemas";
import { Body, Controller, Get, Inject, Param, Patch, Post, Put } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { SuperadminActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { esquemaCentroDelParque, esquemaCrearParque, esquemaEditarParque, esquemaIdCentro, esquemaIdParque } from "./esquemas.js";
import { ParquesEmpresaRepositorio } from "./parques-empresa.repositorio.js";

/** C6: el super admin crea y edita los parques de su empresa y elige sus centros de costo. */
@Controller("empresa/parques")
export class ParquesEmpresaController {
  constructor(@Inject(ParquesEmpresaRepositorio) private readonly parques: ParquesEmpresaRepositorio) {}

  @Get()
  listar(@SuperadminActual() superadmin: UsuarioAutenticado): Promise<ParqueDeLaEmpresa[]> {
    return this.parques.listar(superadmin.id);
  }

  @Post()
  crear(@Body() cuerpo: unknown, @SuperadminActual() superadmin: UsuarioAutenticado): Promise<ParqueDeLaEmpresa> {
    return this.parques.crear(superadmin.id, validar(esquemaCrearParque, cuerpo));
  }

  @Patch(":id")
  editar(
    @Param("id") id: string,
    @Body() cuerpo: unknown,
    @SuperadminActual() superadmin: UsuarioAutenticado,
  ): Promise<ParqueDeLaEmpresa> {
    return this.parques.editar(superadmin.id, validar(esquemaIdParque, id), validar(esquemaEditarParque, cuerpo));
  }

  @Put(":id/centros/:centro")
  cambiarCentro(
    @Param("id") id: string,
    @Param("centro") centro: string,
    @Body() cuerpo: unknown,
    @SuperadminActual() superadmin: UsuarioAutenticado,
  ): Promise<ParqueDeLaEmpresa> {
    const { activo } = validar(esquemaCentroDelParque, cuerpo);
    return this.parques.cambiarCentro(superadmin.id, validar(esquemaIdParque, id), validar(esquemaIdCentro, centro), activo);
  }
}
