import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { ErrorApi } from "../comun/error-api.js";
import { decidirAcceso } from "./decidir-acceso.js";
import { CLAVE_PUBLICA } from "./decoradores.js";
import { SesionesRepositorio } from "./sesiones.repositorio.js";
import { hashDelToken, NOMBRE_COOKIE_SESION } from "./token-sesion.js";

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
    @Inject(SesionesRepositorio) private readonly sesiones: SesionesRepositorio,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const esPublica = this.reflector.getAllAndOverride<boolean | undefined>(CLAVE_PUBLICA, [
      contexto.getHandler(),
      contexto.getClass(),
    ]);
    if (esPublica) {
      return true;
    }

    const peticion = contexto.switchToHttp().getRequest<FastifyRequest>();
    const valorCookie = peticion.cookies[NOMBRE_COOKIE_SESION];
    if (!valorCookie) {
      throw new ErrorApi(401, "SIN_SESION");
    }

    const hash = hashDelToken(valorCookie);
    const sesion = hash ? await this.sesiones.validar(hash) : null;
    if (!hash || !sesion) {
      throw new ErrorApi(401, "SESION_INVALIDA");
    }

    const { estado, perfil } = await this.sesiones.estadoDe(sesion.usuarioId);
    const decision = decidirAcceso({ sesion, estado, perfil });
    if (decision.tipo === "denegar") {
      if (decision.revocarSesion) {
        await this.sesiones.revocar(hash);
      }
      throw new ErrorApi(decision.estadoHttp, decision.codigo);
    }

    peticion.usuario = decision.usuario;
    return true;
  }
}
