import type { FastifyRequest } from "fastify";
import { ErrorApi } from "./error-api.js";

const METODOS_SEGUROS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF (M4): un navegador siempre envía Origin en las escrituras. Si lo trae,
 * debe estar en la lista permitida. Sin Origin (apps nativas, servidores) pasa:
 * esas peticiones no llevan la cookie de un navegador ajeno.
 */
export function verificarOrigen(permitidos: readonly string[]) {
  const lista = new Set(permitidos);
  return async (peticion: FastifyRequest): Promise<void> => {
    if (METODOS_SEGUROS.has(peticion.method)) {
      return;
    }
    const origen = peticion.headers.origin;
    if (origen !== undefined && !lista.has(origen)) {
      throw new ErrorApi(403, "ORIGEN_NO_PERMITIDO");
    }
  };
}
