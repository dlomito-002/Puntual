import { Inject, Injectable } from "@nestjs/common";
import { type DecisionAcceso, decidirAcceso, type EstadoAcceso } from "./decidir-acceso.js";
import { SesionesRepositorio } from "./sesiones.repositorio.js";
import { hashDelToken } from "./token-sesion.js";

type Denegacion = Extract<DecisionAcceso, { tipo: "denegar" }>;
type Permiso = Extract<DecisionAcceso, { tipo: "permitir" }>;

export type ResolucionSesion =
  | { tipo: "sin_cookie" }
  | { tipo: "invalida" }
  | { tipo: "denegada"; hash: Buffer; estado: EstadoAcceso; decision: Denegacion }
  | { tipo: "permitida"; hash: Buffer; usuario: Permiso["usuario"] };

/**
 * Cruza la cookie con la sesión y el perfil vigente (RP-03). Si la sesión
 * quedó obsoleta, la revoca. Lo usan el guard global y el enrutado inicial (A5).
 */
@Injectable()
export class ResolutorSesion {
  constructor(@Inject(SesionesRepositorio) private readonly sesiones: SesionesRepositorio) {}

  async resolver(valorCookie: string | undefined): Promise<ResolucionSesion> {
    if (!valorCookie) {
      return { tipo: "sin_cookie" };
    }
    const hash = hashDelToken(valorCookie);
    const sesion = hash ? await this.sesiones.validar(hash) : null;
    if (!hash || !sesion) {
      return { tipo: "invalida" };
    }

    const { estado, perfil } = await this.sesiones.estadoDe(sesion.usuarioId);
    const decision = decidirAcceso({ sesion, estado, perfil });
    if (decision.tipo === "permitir") {
      return { tipo: "permitida", hash, usuario: decision.usuario };
    }
    if (decision.revocarSesion) {
      await this.sesiones.revocar(hash);
    }
    return { tipo: "denegada", hash, estado, decision };
  }
}

/** Estado para el enrutado inicial de la app (A5). */
export type EstadoPublico =
  | { estado: Exclude<EstadoAcceso, "activo"> }
  | { estado: "activo"; rol: Permiso["usuario"]["rol"] };

export function aEstadoPublico(resolucion: ResolucionSesion): EstadoPublico {
  switch (resolucion.tipo) {
    case "sin_cookie":
    case "invalida":
      return { estado: "sin_sesion" };
    case "permitida":
      return { estado: "activo", rol: resolucion.usuario.rol };
    case "denegada":
      // Una sesión obsoleta ya se revocó: hay que volver a entrar.
      if (resolucion.decision.codigo === "SESION_OBSOLETA" || resolucion.estado === "activo") {
        return { estado: "sin_sesion" };
      }
      return { estado: resolucion.estado };
  }
}
