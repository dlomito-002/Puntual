import { Body, Controller, HttpCode, Inject, Post } from "@nestjs/common";
import { AdmiteSinPerfil, CuentaActual, HashSesionActual } from "../autenticacion/decoradores.js";
import { esquemaTokenEnlace, validar } from "../autenticacion/esquemas.js";
import { hashDelToken } from "../autenticacion/token-sesion.js";
import { ErrorApi } from "../comun/error-api.js";
import { VerificacionRepositorio } from "./verificacion.repositorio.js";
import { VerificadorCorreo } from "./verificador-correo.js";

/**
 * Confirmar el correo de la cuenta en curso (RNF-08). Exige su sesión: si
 * bastara el enlace, quien registra un correo ajeno se lo haría validar a su dueño.
 */
@AdmiteSinPerfil()
@Controller("auth/correo")
export class VerificacionController {
  constructor(
    @Inject(VerificacionRepositorio) private readonly verificacion: VerificacionRepositorio,
    @Inject(VerificadorCorreo) private readonly verificador: VerificadorCorreo,
  ) {}

  @Post("enlace")
  @HttpCode(200)
  async pedirEnlace(
    @CuentaActual() cuentaId: string,
    @HashSesionActual() hashSesion: Buffer,
  ): Promise<{ estado: "enviado" | "ya_confirmado" }> {
    return { estado: await this.verificador.enviar(cuentaId, hashSesion) };
  }

  @Post("confirmar")
  @HttpCode(200)
  async confirmar(
    @Body() cuerpo: unknown,
    @CuentaActual() cuentaId: string,
    @HashSesionActual() hashSesion: Buffer,
  ): Promise<{ confirmado: true }> {
    const hash = hashDelToken(validar(esquemaTokenEnlace, cuerpo).token);
    if (!hash) {
      throw new ErrorApi(400, "SOLICITUD_INVALIDA");
    }
    await this.verificacion.confirmar(cuentaId, hash, hashSesion);
    return { confirmado: true };
  }
}
