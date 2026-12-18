import { Inject, Injectable } from "@nestjs/common";
import { LIMITADOR_VERIFICACION, type LimitadorIntentos } from "../autenticacion/limitador-intentos.js";
import { emitirToken } from "../autenticacion/token-sesion.js";
import { ErrorApi } from "../comun/error-api.js";
import type { Configuracion } from "../configuracion/configuracion.js";
import { CONFIGURACION } from "../configuracion/token.js";
import { Cartero } from "../correo/cartero.js";
import type { MensajeCorreo } from "../correo/correo.js";
import { correoVerificacion } from "./correo-verificacion.js";
import { VerificacionRepositorio } from "./verificacion.repositorio.js";

/** Envía los enlaces que confirman el correo, con un tope por cuenta. */
@Injectable()
export class VerificadorCorreo {
  constructor(
    @Inject(CONFIGURACION) private readonly configuracion: Configuracion,
    @Inject(VerificacionRepositorio) private readonly verificacion: VerificacionRepositorio,
    @Inject(Cartero) private readonly cartero: Cartero,
    @Inject(LIMITADOR_VERIFICACION) private readonly envios: LimitadorIntentos,
  ) {}

  /** Al registrarse: sin hacer esperar. Si no sale, la persona puede pedir otro. */
  enviarEnSegundoPlano(cuentaId: string, hashSesion: Buffer): void {
    this.envios.registrarFallo(cuentaId);
    this.cartero.enviarEnSegundoPlano(() => this.preparar(cuentaId, hashSesion));
  }

  /** A petición de la persona: espera y dice si salió. */
  async enviar(cuentaId: string, hashSesion: Buffer): Promise<"enviado" | "ya_confirmado"> {
    if (this.envios.estaBloqueada(cuentaId)) {
      throw new ErrorApi(429, "DEMASIADAS_SOLICITUDES");
    }
    // Se reserva antes de esperar nada, para que una ráfaga no se salte el tope.
    this.envios.registrarFallo(cuentaId);
    const mensaje = await this.preparar(cuentaId, hashSesion);
    if (!mensaje) {
      this.envios.descontar(cuentaId);
      return "ya_confirmado";
    }
    if (!(await this.cartero.enviar(mensaje))) {
      this.envios.descontar(cuentaId);
      throw new ErrorApi(502, "ENLACE_NO_ENVIADO");
    }
    return "enviado";
  }

  private async preparar(cuentaId: string, hashSesion: Buffer): Promise<MensajeCorreo | null> {
    const token = emitirToken();
    const para = await this.verificacion.emitir(cuentaId, token.hash, hashSesion);
    const { correoRemitente: de, urlApp } = this.configuracion;
    return para === null ? null : correoVerificacion({ de, para, urlApp, token: token.valor });
  }
}
