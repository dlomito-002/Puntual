export { normalizarEmail, type ResultadoEmail } from "./cuentas/email.js";
export { type CorreoDeGoogle, googleEsAutoridadDelCorreo } from "./cuentas/autoridad-google.js";
export {
  detectarHorasExtra,
  type HorasDetectadas,
  inicioDeteccion,
  type JornadaConExtra,
  type SolicitudViva,
} from "./jornadas/horas-detectadas.js";
export {
  iniciosDePeriodo,
  type JornadaCerrada,
  minutosPorPeriodo,
  type PorPeriodo,
} from "./jornadas/horas-por-periodo.js";
export {
  csvHorasExtra,
  type EstadoSolicitud,
  type HorasExtra,
  mesDe,
  minutosSolicitados,
  NOMBRE_ESTADO_SOLICITUD,
  type Periodo,
  type TotalesHorasExtra,
  totalesHorasExtra,
} from "./reportes/horas-extras.js";
export { type Coordenadas, desplazamientoMetros, distanciaMetros } from "./ubicacion/distancia.js";
export { leerCoordenadas } from "./ubicacion/coordenadas.js";
export { diaSemana, esNocturno } from "./horarios/horarios.js";
export { instanteDesdeLocal, instanteEscrito, localDesdeInstante, rangoValido } from "./tiempo/hora-local.js";
export { esZonaHoraria } from "./tiempo/zona.js";
export { type NodoCentro, ordenarArbol } from "./centros/arbol.js";
