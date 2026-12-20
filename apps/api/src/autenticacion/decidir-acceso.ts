import type { Rol } from "@carrousel/esquemas";
import type { CodigoError } from "../comun/error-api.js";

export type EstadoAcceso = "sin_sesion" | "sin_perfil" | "perfil_inactivo" | "empresa_inactiva" | "activo";

interface DatosAutorizacion {
  usuarioId: string;
  empresaId: string | null;
  rol: Rol | null;
  centroCostoId: string | null;
}

/** Datos de autorización con los que se emitió la sesión. */
export type SesionValida = DatosAutorizacion;

/** Perfil vigente según la base de datos (app_contexto). */
export interface PerfilVigente extends DatosAutorizacion {
  empresaId: string;
  rol: Rol;
  centroCostoId: string;
}

export interface UsuarioAutenticado {
  id: string;
  empresaId: string;
  rol: Rol;
  centroCostoId: string;
}

export type DecisionAcceso =
  | { tipo: "permitir"; usuario: UsuarioAutenticado }
  | { tipo: "denegar"; estadoHttp: 401 | 403; codigo: CodigoError; revocarSesion: boolean };

interface EntradaDecision {
  sesion: SesionValida;
  estado: EstadoAcceso;
  perfil: PerfilVigente | null;
}

const denegar = (estadoHttp: 401 | 403, codigo: CodigoError, revocarSesion = false): DecisionAcceso => ({
  tipo: "denegar",
  estadoHttp,
  codigo,
  revocarSesion,
});

const coincide = (sesion: SesionValida, perfil: PerfilVigente): boolean =>
  sesion.usuarioId === perfil.usuarioId &&
  sesion.empresaId === perfil.empresaId &&
  sesion.rol === perfil.rol &&
  sesion.centroCostoId === perfil.centroCostoId;

/**
 * Doc 03, «Cómo se decide un permiso»: la petición se evalúa con el estado
 * vigente de la persona. Si la sesión no coincide con el perfil, se deniega y
 * se revoca (RP-03). Ante cualquier duda se deniega (RP-01).
 */
export function decidirAcceso({ sesion, estado, perfil }: EntradaDecision): DecisionAcceso {
  switch (estado) {
    case "sin_sesion":
      return denegar(401, "SESION_INVALIDA");
    case "sin_perfil":
      return denegar(403, "SIN_PERFIL");
    case "perfil_inactivo":
    case "empresa_inactiva":
      return denegar(403, "ACCESO_BLOQUEADO");
    case "activo":
      break;
  }
  if (!perfil) {
    return denegar(403, "ACCESO_BLOQUEADO");
  }
  if (!coincide(sesion, perfil)) {
    return denegar(401, "SESION_OBSOLETA", true);
  }
  return {
    tipo: "permitir",
    usuario: { id: perfil.usuarioId, empresaId: perfil.empresaId, rol: perfil.rol, centroCostoId: perfil.centroCostoId },
  };
}
