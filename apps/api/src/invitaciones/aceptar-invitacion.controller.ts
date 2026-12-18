import { Body, Controller, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Contrasenas } from "../autenticacion/contrasenas.js";
import { leerCookieSesion, ponerCookieSesion } from "../autenticacion/cookie-sesion.js";
import { correoContrasenaCambiada } from "../autenticacion/correo-recuperacion.js";
import { Publica } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { LIMITADOR_INTENTOS, type LimitadorIntentos } from "../autenticacion/limitador-intentos.js";
import { aEstadoPublico, type EstadoPublico, ResolutorSesion } from "../autenticacion/resolutor-sesion.js";
import { SesionesRepositorio } from "../autenticacion/sesiones.repositorio.js";
import { emitirToken, hashDelToken } from "../autenticacion/token-sesion.js";
import { ErrorApi } from "../comun/error-api.js";
import type { Configuracion } from "../configuracion/configuracion.js";
import { CONFIGURACION } from "../configuracion/token.js";
import { Cartero } from "../correo/cartero.js";
import { esquemaAceptar, esquemaConsultar } from "./esquemas.js";
import { type InvitacionRecibida, InvitacionesRepositorio } from "./invitaciones.repositorio.js";

function hashInvitacion(token: string): Buffer {
  const hash = hashDelToken(token);
  if (!hash) {
    throw new ErrorApi(400, "SOLICITUD_INVALIDA");
  }
  return hash;
}

/**
 * C3, lado de la persona invitada. Bajo /auth para compartir su límite por IP.
 * Son POST: ni el token va en la URL ni un antivirus que abra el enlace acepta.
 */
@Controller("auth/invitacion")
export class AceptarInvitacionController {
  constructor(
    @Inject(CONFIGURACION) private readonly configuracion: Configuracion,
    @Inject(InvitacionesRepositorio) private readonly invitaciones: InvitacionesRepositorio,
    @Inject(Contrasenas) private readonly contrasenas: Contrasenas,
    @Inject(SesionesRepositorio) private readonly sesiones: SesionesRepositorio,
    @Inject(ResolutorSesion) private readonly resolutor: ResolutorSesion,
    @Inject(Cartero) private readonly cartero: Cartero,
    @Inject(LIMITADOR_INTENTOS) private readonly intentosLogin: LimitadorIntentos,
  ) {}

  @Publica()
  @Post("consultar")
  @HttpCode(200)
  async consultar(@Body() cuerpo: unknown): Promise<InvitacionRecibida> {
    const { token } = validar(esquemaConsultar, cuerpo);
    return this.vigente(hashInvitacion(token));
  }

  /** Da el perfil e inicia sesión. */
  @Publica()
  @Post("aceptar")
  @HttpCode(200)
  async aceptar(
    @Body() cuerpo: unknown,
    @Req() peticion: FastifyRequest,
    @Res({ passthrough: true }) respuesta: FastifyReply,
  ): Promise<EstadoPublico> {
    const { token, contrasena } = validar(esquemaAceptar, cuerpo);
    const { cookieSegura, vigenciaSesionHoras, correoRemitente } = this.configuracion;
    const hash = hashInvitacion(token);
    // Antes de calcular el hash de la contraseña, que es caro. Al aceptar se vuelve a comprobar.
    await this.vigente(hash);
    const sesion = emitirToken();
    const contrasenaHash = contrasena === undefined ? null : await this.contrasenas.hashear(contrasena);
    const aceptada = await this.invitaciones.aceptar(hash, contrasenaHash, sesion.hash, vigenciaSesionHoras);
    if (contrasenaHash) {
      this.intentosLogin.reiniciar(aceptada.email);
    }
    if (contrasenaHash && aceptada.cuentaPrevia) {
      const aviso = correoContrasenaCambiada(correoRemitente, aceptada.email);
      this.cartero.enviarEnSegundoPlano(() => Promise.resolve(aviso));
    }
    await this.sesiones.revocarCookie(leerCookieSesion(peticion, cookieSegura));
    ponerCookieSesion(respuesta, sesion.valor, aceptada.expiraEn, cookieSegura);
    return aEstadoPublico(await this.resolutor.resolver(sesion.valor));
  }

  private async vigente(hash: Buffer): Promise<InvitacionRecibida> {
    const invitacion = await this.invitaciones.consultar(hash);
    if (!invitacion) {
      throw new ErrorApi(400, "ENLACE_INVALIDO");
    }
    return invitacion;
  }
}
