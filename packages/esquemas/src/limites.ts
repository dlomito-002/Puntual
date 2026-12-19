/** Motivo con el que se rechaza un alta (C2). */
export const MOTIVO_RECHAZO_MAXIMO = 500;
/** Motivo de un ajuste de jornada (RN-20). */
export const MOTIVO_AJUSTE_MAXIMO = 500;
/** Justificación de unas horas extras, sin contar los espacios de los extremos (B3). */
export const JUSTIFICACION_MINIMA = 10;
export const JUSTIFICACION_MAXIMA = 2000;
/** Comentario del admin al revisar (C1). */
export const COMENTARIO_REVISION_MAXIMO = 2000;
/** Minutos de tolerancia de un horario, a la entrada y a la salida (doc 02). */
export const TOLERANCIA_MAXIMA_MIN = 240;
export const TOLERANCIA_POR_DEFECTO_MIN = 10;
/** Mínimo de longitud de una contraseña nueva. */
export const CONTRASENA_MINIMA = 10;
/** Máximo: acota el coste de argon2 frente a cuerpos enormes. */
export const CONTRASENA_MAXIMA = 128;
