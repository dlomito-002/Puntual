import { Body, Controller, Get, HttpCode, Inject, Post } from "@nestjs/common";
import { AdmiteSinPerfil, CuentaActual, HashSesionActual } from "../autenticacion/decoradores.js";
import { validar } from "../autenticacion/esquemas.js";
import { LIMITADOR_CODIGOS_EMPRESA, type LimitadorIntentos } from "../autenticacion/limitador-intentos.js";
import { ErrorApi } from "../comun/error-api.js";
import { AltasRepositorio, type MiAlta, type MiSolicitud } from "./altas.repositorio.js";
import { esquemaSolicitarAlta } from "./esquemas.js";

/**
 * A4: alta de una cuenta sin perfil. Bajo /auth para compartir su límite por IP.
 * La app sabe que la aprobaron cuando GET /auth/estado pasa a "activo".
 */
@AdmiteSinPerfil()
@Controller("auth/alta")
export class SolicitarAltaController {
  constructor(
    @Inject(AltasRepositorio) private readonly altas: AltasRepositorio,
    @Inject(LIMITADOR_CODIGOS_EMPRESA) private readonly codigosFallidos: LimitadorIntentos,
  ) {}

  /** Envía la solicitud; si había una pendiente, la sustituye. */
  @Post()
  @HttpCode(201)
  async solicitar(
    @Body() cuerpo: unknown,
    @CuentaActual() cuentaId: string,
    @HashSesionActual() hashSesion: Buffer,
  ): Promise<MiSolicitud> {
    const datos = validar(esquemaSolicitarAlta, cuerpo);
    if (this.codigosFallidos.estaBloqueada(cuentaId)) {
      throw new ErrorApi(429, "DEMASIADAS_SOLICITUDES");
    }
    // Se reserva antes de esperar nada, para que una ráfaga no se salte el tope.
    this.codigosFallidos.registrarFallo(cuentaId);
    try {
      const solicitud = await this.altas.solicitar(cuentaId, datos, hashSesion);
      this.codigosFallidos.descontar(cuentaId);
      return solicitud;
    } catch (error) {
      if (!(error instanceof ErrorApi && error.codigo === "CODIGO_EMPRESA_INVALIDO")) {
        this.codigosFallidos.descontar(cuentaId);
      }
      throw error;
    }
  }

  @Get()
  mia(@CuentaActual() cuentaId: string): Promise<MiAlta> {
    return this.altas.mia(cuentaId);
  }
}
