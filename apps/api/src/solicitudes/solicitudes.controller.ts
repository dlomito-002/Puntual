import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual, UsuarioActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { LIMITADOR_SOLICITUDES, type LimitadorIntentos } from "../autenticacion/limitador-intentos.js";
import { ErrorApi } from "../comun/error-api.js";
import { esquemaIdSolicitud, esquemaRevisar, esquemaSolicitar } from "./esquemas.js";
import { type Solicitud, type SolicitudPendiente, SolicitudesRepositorio } from "./solicitudes.repositorio.js";

/** Horas extras: pedirlas y cancelarlas (B3, B5), y la bandeja del admin (C1). */
@Controller("solicitudes")
export class SolicitudesController {
  constructor(
    @Inject(SolicitudesRepositorio) private readonly solicitudes: SolicitudesRepositorio,
    @Inject(LIMITADOR_SOLICITUDES) private readonly creadas: LimitadorIntentos,
  ) {}

  @Post()
  @HttpCode(201)
  async solicitar(@Body() cuerpo: unknown, @UsuarioActual() usuario: UsuarioAutenticado): Promise<Solicitud> {
    const datos = validar(esquemaSolicitar, cuerpo);
    if (this.creadas.estaBloqueada(usuario.id)) {
      throw new ErrorApi(429, "DEMASIADAS_HORAS_EXTRA");
    }
    // Se reserva antes de esperar nada, para que una ráfaga no se salte el tope.
    this.creadas.registrarFallo(usuario.id);
    try {
      return await this.solicitudes.crear(usuario.id, datos);
    } catch (error) {
      this.creadas.descontar(usuario.id);
      throw error;
    }
  }

  @Get()
  mias(@UsuarioActual() usuario: UsuarioAutenticado): Promise<Solicitud[]> {
    return this.solicitudes.mias(usuario.id);
  }

  @Post(":id/cancelar")
  @HttpCode(200)
  async cancelar(@Param("id") id: string, @UsuarioActual() usuario: UsuarioAutenticado): Promise<{ cancelada: true }> {
    await this.solicitudes.cancelar(usuario.id, validar(esquemaIdSolicitud, id));
    return { cancelada: true };
  }

  @Get("pendientes")
  pendientes(@AdminActual() admin: UsuarioAutenticado): Promise<SolicitudPendiente[]> {
    return this.solicitudes.pendientes(admin.id);
  }

  @Post(":id/aprobar")
  @HttpCode(200)
  async aprobar(
    @Param("id") id: string,
    @Body() cuerpo: unknown,
    @AdminActual() admin: UsuarioAutenticado,
  ): Promise<{ aprobada: true }> {
    const { comentario } = validar(esquemaRevisar, cuerpo);
    await this.solicitudes.revisar(admin.id, validar(esquemaIdSolicitud, id), "aprobada", comentario);
    return { aprobada: true };
  }

  @Post(":id/rechazar")
  @HttpCode(200)
  async rechazar(
    @Param("id") id: string,
    @Body() cuerpo: unknown,
    @AdminActual() admin: UsuarioAutenticado,
  ): Promise<{ rechazada: true }> {
    const { comentario } = validar(esquemaRevisar, cuerpo);
    await this.solicitudes.revisar(admin.id, validar(esquemaIdSolicitud, id), "rechazada", comentario);
    return { rechazada: true };
  }
}
