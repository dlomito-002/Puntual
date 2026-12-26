import { ENLACES } from "@carrousel/esquemas";

export const RUTAS = {
  ...ENLACES,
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
  reporte: "/equipo/reporte",
  horarios: "/equipo/horarios",
  invitaciones: "/equipo/invitaciones",
  parques: "/equipo/parques",
  personas: "/equipo/personas",
  empresa: "/equipo/empresa",
  perfil: "/perfil",
} as const;
