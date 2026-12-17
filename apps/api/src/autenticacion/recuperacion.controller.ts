import { Body, Controller, HttpCode, Inject, Post, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { ErrorApi } from "../comun/error-api.js";
import type { Configuracion } from "../configuracion/configuracion.js";
import { CONFIGURACION } from "../configuracion/token.js";
import { Cartero } from "../correo/cartero.js";
import type { MensajeCorreo } from "../correo/correo.js";
import { Contrasenas } from "./contrasenas.js";
import { borrarCookieSesion } from "./cookie-sesion.js";
import { correoContrasenaCambiada, correoRecuperacion } from "./correo-recuperacion.js";
import { Publica } from "./decoradores.js";
import { esquemaConfirmarRecuperacion, esquemaPedirRecuperacion, validar } from "./esquemas.js";
import { LIMITADOR_INTENTOS, LIMITADOR_RECUPERACION, type LimitadorIntentos } from "./limitador-intentos.js";
import { RecuperacionRepositorio } from "./recuperacion.repositorio.js";
import { emitirToken, hashDelToken } from "./token-sesion.js";

/** A3: recuperar la contraseña con un enlace enviado al correo de la cuenta. */
@Controller("auth/recuperacion")
export class RecuperacionController {
  constructor(
    @Inject(CONFIGURACION) private readonly configuracion: Configuracion,
    @Inject(RecuperacionRepositorio) private readonly recuperacion: RecuperacionRepositorio,
    @Inject(Contrasenas) private readonly contrasenas: Contrasenas,
    @Inject(Cartero) private readonly cartero: Cartero,
    @Inject(LIMITADOR_INTENTOS) private readonly intentosLogin: LimitadorIntentos,
    @Inject(LIMITADOR_RECUPERACION) private readonly enviosPorCorreo: LimitadorIntentos,
  ) {}

  /**
   * Responde siempre lo mismo y sin consultar nada: la búsqueda de la cuenta y
   * el envío van en segundo plano, así que ni la respuesta ni su duración
   * revelan qué correos existen. Cada correo recibe como mucho unos pocos
   * enlaces por ventana (bombardeo); al agotarlos, los ya enviados siguen valiendo.
   */
  @Publica()
  @Post()
  @HttpCode(202)
  pedir(@Body() cuerpo: unknown): { enviado: true } {
    const { email } = validar(esquemaPedirRecuperacion, cuerpo);
    if (!this.enviosPorCorreo.estaBloqueada(email)) {
      this.enviosPorCorreo.registrarFallo(email);
      this.cartero.enviarEnSegundoPlano(() => this.prepararEnlace(email));
    }
    return { enviado: true };
  }

  /** Fija la nueva contraseña y cierra todas las sesiones de la cuenta. */
  @Publica()
  @Post("confirmar")
  @HttpCode(200)
  async confirmar(
    @Body() cuerpo: unknown,
    @Res({ passthrough: true }) respuesta: FastifyReply,
  ): Promise<{ restablecida: true }> {
    const { token, contrasena } = validar(esquemaConfirmarRecuperacion, cuerpo);
    const hash = hashDelToken(token);
    if (!hash) {
      throw new ErrorApi(400, "SOLICITUD_INVALIDA");
    }
    const cuenta = await this.recuperacion.consumir(hash, await this.contrasenas.hashear(contrasena));
    if (!cuenta) {
      throw new ErrorApi(400, "ENLACE_INVALIDO");
    }
    this.intentosLogin.reiniciar(cuenta.email);
    borrarCookieSesion(respuesta, this.configuracion.cookieSegura);
    const de = this.configuracion.correoRemitente;
    this.cartero.enviarEnSegundoPlano(() => Promise.resolve(correoContrasenaCambiada(de, cuenta.email)));
    return { restablecida: true };
  }

  /** Emite el enlace si el correo tiene cuenta; si no, no hay nada que enviar. */
  private async prepararEnlace(email: string): Promise<MensajeCorreo | null> {
    const token = emitirToken();
    const minutos = this.configuracion.vigenciaRecuperacionMinutos;
    if (!(await this.recuperacion.emitir(email, token.hash, minutos))) {
      return null;
    }
    return correoRecuperacion({
      de: this.configuracion.correoRemitente,
      para: email,
      urlApp: this.configuracion.urlApp,
      token: token.valor,
      minutos,
    });
  }
}
