/** Las tres primeras también están en los correos de la API: no se pueden cambiar por separado. */
export const RUTAS = {
  invitacion: "/invitacion",
  restablecer: "/restablecer-contrasena",
  confirmarCorreo: "/confirmar-correo",
  /** La API devuelve aquí los fallos del acceso con Google. */
  acceso: "/acceso",
  registro: "/registro",
  recuperar: "/recuperar",
  inicio: "/",
  marcar: "/marcar",
  altas: "/altas",
  invitaciones: "/invitaciones",
  perfil: "/perfil",
} as const;
