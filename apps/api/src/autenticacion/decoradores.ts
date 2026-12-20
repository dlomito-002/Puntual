import { esAdmin } from "@carrousel/esquemas";
import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { ErrorApi } from "../comun/error-api.js";
import type { UsuarioAutenticado } from "./decidir-acceso.js";

declare module "fastify" {
  interface FastifyRequest {
    usuario?: UsuarioAutenticado;
    /** Cuenta de la sesión en curso, tenga perfil o no. */
    cuentaId?: string;
    /** SHA-256 del token de la sesión en curso (para conservarla al cambiar la contraseña). */
    hashSesion?: Buffer;
  }
}

export const CLAVE_PUBLICA = "carrousel:publica";

/** Marca una ruta como accesible sin sesión. Todo lo demás exige sesión (RP-01). */
export const Publica = (): MethodDecorator & ClassDecorator => SetMetadata(CLAVE_PUBLICA, true);

export const CLAVE_SIN_PERFIL = "carrousel:sin-perfil";

/** La ruta admite también una sesión cuya cuenta aún no tiene perfil (A4). Las cuentas bloqueadas siguen fuera. */
export const AdmiteSinPerfil = (): MethodDecorator & ClassDecorator => SetMetadata(CLAVE_SIN_PERFIL, true);

function usuarioDe(contexto: ExecutionContext): UsuarioAutenticado {
  const usuario = contexto.switchToHttp().getRequest<FastifyRequest>().usuario;
  if (!usuario) {
    throw new ErrorApi(401, "SIN_SESION");
  }
  return usuario;
}

/** Usuario autenticado por el guard. Falla cerrado si no existe. */
export const UsuarioActual = createParamDecorator((_dato: unknown, contexto: ExecutionContext) => usuarioDe(contexto));

/** Cuenta de la sesión en curso. Para rutas con @AdmiteSinPerfil(). Falla cerrado si no existe. */
export const CuentaActual = createParamDecorator((_dato: unknown, contexto: ExecutionContext): string => {
  const { cuentaId } = contexto.switchToHttp().getRequest<FastifyRequest>();
  if (!cuentaId) {
    throw new ErrorApi(401, "SIN_SESION");
  }
  return cuentaId;
});

function exigir(contexto: ExecutionContext, puede: (usuario: UsuarioAutenticado) => boolean): UsuarioAutenticado {
  const usuario = usuarioDe(contexto);
  if (!puede(usuario)) {
    throw new ErrorApi(403, "SIN_PERMISO");
  }
  return usuario;
}

/** Como UsuarioActual, pero 403 si no es admin o super admin. La base de datos lo comprueba igualmente. */
export const AdminActual = createParamDecorator((_dato: unknown, contexto: ExecutionContext) =>
  exigir(contexto, ({ rol }) => esAdmin(rol)),
);

/** Para lo que solo hace el super admin (doc 03). La base de datos lo comprueba igualmente. */
export const SuperadminActual = createParamDecorator((_dato: unknown, contexto: ExecutionContext) =>
  exigir(contexto, ({ rol }) => rol === "superadmin"),
);

/** Hash de la sesión validada por el guard. Falla cerrado si no existe. */
export const HashSesionActual = createParamDecorator((_dato: unknown, contexto: ExecutionContext): Buffer => {
  const hash = contexto.switchToHttp().getRequest<FastifyRequest>().hashSesion;
  if (!hash) {
    throw new ErrorApi(401, "SIN_SESION");
  }
  return hash;
});
