import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import type { UsuarioAutenticado } from "../autenticacion/decidir-acceso.js";
import { AdminActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import {
  LIMITADOR_INVITACIONES_ADMIN,
  LIMITADOR_INVITACIONES_CORREO,
  type LimitadorIntentos,
} from "../autenticacion/limitador-intentos.js";
import { emitirToken } from "../autenticacion/token-sesion.js";
import { ErrorApi } from "../comun/error-api.js";
import type { Configuracion } from "../configuracion/configuracion.js";
import { CONFIGURACION } from "../configuracion/token.js";
import { Cartero } from "../correo/cartero.js";
import { correoInvitacion } from "./correo-invitacion.js";
import { esquemaId, esquemaInvitar } from "./esquemas.js";
import { type InvitacionPendiente, InvitacionesRepositorio } from "./invitaciones.repositorio.js";

/** C3, lado del admin: invitar, ver las pendientes y anularlas. */
@Controller("invitaciones")
export class InvitacionesController {
  constructor(
    @Inject(CONFIGURACION) private readonly configuracion: Configuracion,
    @Inject(InvitacionesRepositorio) private readonly invitaciones: InvitacionesRepositorio,
    @Inject(Cartero) private readonly cartero: Cartero,
    @Inject(LIMITADOR_INVITACIONES_CORREO) private readonly porCorreo: LimitadorIntentos,
    @Inject(LIMITADOR_INVITACIONES_ADMIN) private readonly porAdmin: LimitadorIntentos,
  ) {}

  /** Espera al correo: si no sale, anula la invitación y el admin lo sabe. */
  @Post()
  @HttpCode(201)
  async invitar(@Body() cuerpo: unknown, @AdminActual() admin: UsuarioAutenticado): Promise<{ id: string; expiraEn: Date }> {
    const datos = validar(esquemaInvitar, cuerpo);
    if (this.porCorreo.estaBloqueada(datos.email) || this.porAdmin.estaBloqueada(admin.id)) {
      throw new ErrorApi(429, "DEMASIADAS_INVITACIONES");
    }
    // Se reserva antes de esperar nada, para que una ráfaga no se salte el tope.
    this.porCorreo.registrarFallo(datos.email);
    this.porAdmin.registrarFallo(admin.id);

    const token = emitirToken();
    const { id, expira, empresa } = await this.invitaciones.crear(admin.id, datos, token.hash).catch((error: unknown) => {
      // No salió ningún correo. Para el admin sí cuenta: si no, podría tantear qué correos tienen perfil.
      this.porCorreo.descontar(datos.email);
      throw error;
    });
    const { correoRemitente: de, urlApp } = this.configuracion;
    const mensaje = correoInvitacion({ de, para: datos.email, urlApp, token: token.valor, empresa, expira });
    if (!(await this.cartero.enviar(mensaje))) {
      this.porCorreo.descontar(datos.email);
      this.porAdmin.descontar(admin.id);
      await this.invitaciones.anular(admin.id, id);
      throw new ErrorApi(502, "CORREO_NO_ENVIADO");
    }
    return { id, expiraEn: expira };
  }

  @Get()
  pendientes(@AdminActual() admin: UsuarioAutenticado): Promise<InvitacionPendiente[]> {
    return this.invitaciones.pendientes(admin.id);
  }

  @Delete(":id")
  async anular(@Param("id") id: string, @AdminActual() admin: UsuarioAutenticado): Promise<{ anulada: true }> {
    if (!(await this.invitaciones.anular(admin.id, validar(esquemaId, id)))) {
      throw new ErrorApi(404, "NO_ENCONTRADO");
    }
    return { anulada: true };
  }
}
