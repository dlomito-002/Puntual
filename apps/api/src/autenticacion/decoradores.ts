import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { ErrorApi } from "../comun/error-api.js";
import type { UsuarioAutenticado } from "./decidir-acceso.js";

declare module "fastify" {
  interface FastifyRequest {
    usuario?: UsuarioAutenticado;
    /** SHA-256 del token de la sesión en curso (para conservarla al cambiar la contraseña). */
    hashSesion?: Buffer;
  }
}

export const CLAVE_PUBLICA = "carrousel:publica";

/** Marca una ruta como accesible sin sesión. Todo lo demás exige sesión (RP-01). */
export const Publica = (): MethodDecorator & ClassDecorator => SetMetadata(CLAVE_PUBLICA, true);

/** Usuario autenticado por el guard. Falla cerrado si no existe. */
export const UsuarioActual = createParamDecorator((_dato: unknown, contexto: ExecutionContext): UsuarioAutenticado => {
  const usuario = contexto.switchToHttp().getRequest<FastifyRequest>().usuario;
  if (!usuario) {
    throw new ErrorApi(401, "SIN_SESION");
  }
  return usuario;
});

/** Hash de la sesión validada por el guard. Falla cerrado si no existe. */
export const HashSesionActual = createParamDecorator((_dato: unknown, contexto: ExecutionContext): Buffer => {
  const hash = contexto.switchToHttp().getRequest<FastifyRequest>().hashSesion;
  if (!hash) {
    throw new ErrorApi(401, "SIN_SESION");
  }
  return hash;
});
