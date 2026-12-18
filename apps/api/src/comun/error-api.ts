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
  CREDENCIALES_INVALIDAS: "El correo o la contraseña no son correctos.",
  CORREO_EN_USO: "Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña.",
  CONTRASENA_INCORRECTA: "La contraseña actual no es correcta.",
  CONTRASENA_REQUERIDA: "Elige una contraseña para activar tu acceso.",
  SIN_PERMISO: "No tienes permiso para hacer esto.",
  CENTRO_NO_PERMITIDO: "El centro de costo no está dentro de tu alcance.",
  PERFIL_EXISTENTE: "Ese correo ya pertenece a una persona registrada.",
  CORREO_NO_ENVIADO: "No se pudo enviar el correo, así que la invitación no se creó. Inténtalo de nuevo.",
  DEMASIADAS_INVITACIONES: "Demasiadas invitaciones seguidas. Espera unos minutos e inténtalo de nuevo.",
  YA_TIENES_PERFIL: "Tu cuenta ya tiene un perfil.",
  CODIGO_EMPRESA_INVALIDO: "El código de empresa no es válido. Revísalo con tu administrador.",
  CORREO_SIN_CONFIRMAR: "Confirma tu correo antes de solicitar el alta. Te enviamos un enlace.",
  ENLACE_NO_ENVIADO: "No se pudo enviar el correo. Inténtalo de nuevo.",
  ALTA_NO_PENDIENTE: "Esa solicitud ya no está pendiente.",
  JORNADA_ABIERTA: "Ya tienes una jornada abierta. Marca la salida antes de entrar de nuevo.",
  DEMASIADAS_ENTRADAS: "Demasiadas entradas seguidas. Espera unos minutos e inténtalo de nuevo.",
  SIN_JORNADA_ABIERTA: "No tienes ninguna jornada abierta.",
  PARQUE_NO_PERMITIDO: "Ese parque no está disponible para marcar la entrada.",
  PUESTO_INVALIDO: "El puesto elegido no está disponible.",
  ENLACE_INVALIDO: "El enlace no es válido o caducó. Pide uno nuevo.",
  // Los GOOGLE_* llegan en la redirección (#error=CODIGO), no en un cuerpo JSON.
  GOOGLE_CANCELADO: "Cancelaste el acceso con Google.",
  GOOGLE_FALLIDO: "No se pudo entrar con Google. Inténtalo de nuevo.",
  GOOGLE_CORREO_NO_VERIFICADO: "Tu cuenta de Google no tiene el correo verificado.",
  GOOGLE_NO_VINCULABLE: "Ya existe una cuenta con ese correo. Entra con tu contraseña o recupérala.",
  NO_ENCONTRADO: "El recurso no existe.",
  SOLICITUD_INVALIDA: "La solicitud no es válida.",
  ORIGEN_NO_PERMITIDO: "La solicitud viene de un origen no permitido.",
  TIPO_NO_ADMITIDO: "El formato de la solicitud no es válido.",
  DEMASIADAS_SOLICITUDES: "Demasiados intentos. Espera un minuto e inténtalo de nuevo.",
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
