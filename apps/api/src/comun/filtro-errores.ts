import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { CODIGOS_ERROR, type CodigoError, ErrorApi } from "./error-api.js";
import { fallo } from "./respuesta.js";

const CODIGO_POR_ESTADO: Partial<Record<number, CodigoError>> = {
  [HttpStatus.UNAUTHORIZED]: "SIN_SESION",
  [HttpStatus.NOT_FOUND]: "NO_ENCONTRADO",
  [HttpStatus.BAD_REQUEST]: "SOLICITUD_INVALIDA",
};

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
    if (error instanceof HttpException) {
      const estadoHttp = error.getStatus();
      const codigo = CODIGO_POR_ESTADO[estadoHttp];
      if (codigo) {
        return { estadoHttp, codigo, mensaje: CODIGOS_ERROR[codigo] };
      }
    }
    this.registro.error("Error no controlado", error instanceof Error ? error.stack : String(error));
    return { estadoHttp: HttpStatus.INTERNAL_SERVER_ERROR, codigo: "ERROR_INTERNO", mensaje: CODIGOS_ERROR.ERROR_INTERNO };
  }
}
