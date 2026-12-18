import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { ErrorApi } from "../comun/error-api.js";
import type { Configuracion } from "../configuracion/configuracion.js";
import { CONFIGURACION } from "../configuracion/token.js";
import { leerCookieSesion } from "./cookie-sesion.js";
import { CLAVE_PUBLICA, CLAVE_SIN_PERFIL } from "./decoradores.js";
import { ResolutorSesion } from "./resolutor-sesion.js";

/**
 * Guard global (RP-01: cerrado por defecto). En cada petición:
 * 1. la cookie identifica la sesión;
 * 2. se carga el perfil vigente;
 * 3. si la sesión no coincide con él, se deniega y se revoca (RP-03, RNF-03).
 * RLS vuelve a aplicar el perfil vigente en cada consulta posterior.
 */
@Injectable()
export class GuardSesion implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ResolutorSesion) private readonly resolutor: ResolutorSesion,
    @Inject(CONFIGURACION) private readonly configuracion: Configuracion,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    if (this.tieneMarca(contexto, CLAVE_PUBLICA)) {
      return true;
    }

    const peticion = contexto.switchToHttp().getRequest<FastifyRequest>();
    const resolucion = await this.resolutor.resolver(leerCookieSesion(peticion, this.configuracion.cookieSegura));
    switch (resolucion.tipo) {
      case "sin_cookie":
        throw new ErrorApi(401, "SIN_SESION");
      case "invalida":
        throw new ErrorApi(401, "SESION_INVALIDA");
      case "denegada":
        if (resolucion.decision.codigo === "SIN_PERFIL" && this.tieneMarca(contexto, CLAVE_SIN_PERFIL)) {
          peticion.cuentaId = resolucion.cuentaId;
          peticion.hashSesion = resolucion.hash;
          return true;
        }
        throw new ErrorApi(resolucion.decision.estadoHttp, resolucion.decision.codigo);
      case "permitida":
        peticion.usuario = resolucion.usuario;
        peticion.cuentaId = resolucion.usuario.id;
        peticion.hashSesion = resolucion.hash;
        return true;
    }
  }

  private tieneMarca(contexto: ExecutionContext, clave: string): boolean {
    return this.reflector.getAllAndOverride<boolean | undefined>(clave, [contexto.getHandler(), contexto.getClass()]) === true;
  }
}
