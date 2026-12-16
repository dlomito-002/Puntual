/**
 * RNF-11: errores claros y distinguibles. El código es estable (lo usan la app
 * y las pruebas); el mensaje es legible y nunca incluye detalles internos.
 */
export const CODIGOS_ERROR = {
  SIN_SESION: "Inicia sesión para continuar.",
  SESION_INVALIDA: "Tu sesión no es válida o caducó. Inicia sesión de nuevo.",
  SESION_OBSOLETA: "Tus permisos cambiaron. Inicia sesión de nuevo.",
  SIN_PERFIL: "Tu cuenta todavía no tiene un perfil asignado.",
  ACCESO_BLOQUEADO: "Tu acceso está bloqueado. Contacta con tu administrador.",
  NO_ENCONTRADO: "El recurso no existe.",
  SOLICITUD_INVALIDA: "La solicitud no es válida.",
  ERROR_INTERNO: "Ocurrió un error inesperado. Inténtalo de nuevo.",
} as const;

export type CodigoError = keyof typeof CODIGOS_ERROR;

export class ErrorApi extends Error {
  readonly estadoHttp: number;
  readonly codigo: CodigoError;

  constructor(estadoHttp: number, codigo: CodigoError, mensaje: string = CODIGOS_ERROR[codigo]) {
    super(mensaje);
    this.name = "ErrorApi";
    this.estadoHttp = estadoHttp;
    this.codigo = codigo;
  }
}
