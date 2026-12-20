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
  horasExtras: "/horas-extras",
  solicitarHoras: "/horas-extras/solicitar",
  ajustes: "/jornadas/:id/ajustes",
  miHorario: "/horario",
  equipo: "/equipo",
  aprobaciones: "/equipo/horas-extras",
  altas: "/equipo/altas",
  cumplimiento: "/equipo/cumplimiento",
  horarios: "/equipo/horarios",
  invitaciones: "/equipo/invitaciones",
  empresa: "/equipo/empresa",
  perfil: "/perfil",
} as const;
