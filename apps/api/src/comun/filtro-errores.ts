import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { CODIGOS_ERROR, type CodigoError, ErrorApi } from "./error-api.js";
import { fallo } from "./respuesta.js";

const CODIGO_POR_ESTADO: Partial<Record<number, CodigoError>> = {
  [HttpStatus.UNAUTHORIZED]: "SIN_SESION",
  [HttpStatus.NOT_FOUND]: "NO_ENCONTRADO",
  [HttpStatus.BAD_REQUEST]: "SOLICITUD_INVALIDA",
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: "TIPO_NO_ADMITIDO",
  [HttpStatus.TOO_MANY_REQUESTS]: "DEMASIADAS_SOLICITUDES",
};

/**
 * Estado HTTP de un error conocido: HttpException de Nest o error de Fastify y
 * sus plugins (JSON mal formado, tipo de contenido no admitido…), que traen
 * statusCode. Solo se confía en los 4xx; el resto es un error interno.
 */
function estadoDeError(error: unknown): number | null {
  if (error instanceof HttpException) {
    return error.getStatus();
  }
  const estado = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof estado === "number" && estado >= 400 && estado < 500 ? estado : null;
}

/**
 * RNF-07: toda respuesta de error usa el envoltorio común y no expone
 * detalles internos. Los errores inesperados se registran en el servidor.
 */
@Catch()
export class FiltroErrores implements ExceptionFilter {
  private readonly registro = new Logger(FiltroErrores.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const respuesta = host.switchToHttp().getResponse<FastifyReply>();
    const { estadoHttp, codigo, mensaje } = this.traducir(error);
    void respuesta.status(estadoHttp).send(fallo(codigo, mensaje));
  }

  private traducir(error: unknown): { estadoHttp: number; codigo: CodigoError; mensaje: string } {
    if (error instanceof ErrorApi) {
      return { estadoHttp: error.estadoHttp, codigo: error.codigo, mensaje: error.message };
    }
    const estadoHttp = estadoDeError(error);
    if (estadoHttp !== null) {
      // Un 4xx sin código propio (413, 405…) sigue siendo culpa de la solicitud.
      const codigo = CODIGO_POR_ESTADO[estadoHttp] ?? "SOLICITUD_INVALIDA";
      return { estadoHttp, codigo, mensaje: CODIGOS_ERROR[codigo] };
    }
    this.registro.error("Error no controlado", error instanceof Error ? error.stack : String(error));
    return { estadoHttp: HttpStatus.INTERNAL_SERVER_ERROR, codigo: "ERROR_INTERNO", mensaje: CODIGOS_ERROR.ERROR_INTERNO };
  }
}
