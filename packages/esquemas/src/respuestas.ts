import { z } from "zod";
import { ROLES } from "./roles.js";

/**
 * Respuestas de la API que usa la app (RNF-22). La app las valida al recibirlas
 * y `apps/api/test/contrato.test.ts` comprueba que la API real las cumple.
 * Son tolerantes a campos nuevos: una app instalada puede ir por detrás de la API.
 */
const instante = z.iso.datetime().transform((texto) => new Date(texto));
const rol = z.enum(ROLES);

/** A5: adónde enviar a la persona al abrir la app. */
export const esquemaEstado = z.discriminatedUnion("estado", [
  z.object({ estado: z.literal("sin_sesion") }),
  z.object({ estado: z.literal("sin_perfil") }),
  z.object({ estado: z.literal("perfil_inactivo") }),
  z.object({ estado: z.literal("empresa_inactiva") }),
  z.object({ estado: z.literal("activo"), rol }),
]);

export const esquemaGoogleDisponible = z.object({ disponible: z.boolean() });

export const esquemaMiSolicitud = z.object({
  id: z.uuid(),
  estado: z.enum(["pendiente", "aprobado", "rechazado"]),
  nombre: z.string(),
  puesto: z.string(),
  motivoRechazo: z.string().nullable(),
  creadaEn: instante,
});

/** A4: correo de la cuenta y última solicitud de alta. */
export const esquemaMiAlta = z.object({
  email: z.string(),
  emailVerificado: z.boolean(),
  solicitud: esquemaMiSolicitud.nullable(),
});

export const esquemaEnlaceCorreo = z.object({ estado: z.enum(["enviado", "ya_confirmado"]) });

/** C3: lo que ve la persona invitada antes de aceptar. */
export const esquemaInvitacionRecibida = z.object({
  empresa: z.string(),
  email: z.string(),
  nombre: z.string(),
  rol,
  requiereContrasena: z.boolean(),
});

/** A6. */
export const esquemaMiPerfil = z.object({
  id: z.uuid(),
  email: z.string(),
  nombreCompleto: z.string(),
  rol,
  empresa: z.object({ id: z.uuid(), nombre: z.string(), zonaHoraria: z.string() }),
  /** RN-28: si algún admin puede revisar sus horas extras. */
  tieneRevisor: z.boolean(),
});

/** B2: parques donde se puede marcar la entrada. La geocerca es solo para el mapa. */
export const esquemaParques = z.array(
  z.object({
    id: z.uuid(),
    nombre: z.string(),
    latitud: z.number(),
    longitud: z.number(),
    radioMetros: z.number(),
  }),
);

/** C6: un parque con todos sus centros, también los desactivados. El principal va primero. */
export const esquemaParqueEmpresa = z.object({
  id: z.uuid(),
  codigo: z.string(),
  nombre: z.string(),
  direccion: z.string().nullable(),
  latitud: z.number(),
  longitud: z.number(),
  radioMetros: z.number(),
  activo: z.boolean(),
  centros: z.array(
    z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), principal: z.boolean(), activo: z.boolean() }),
  ),
});
export const esquemaParquesEmpresa = z.array(esquemaParqueEmpresa);

export const esquemaJornada = z.object({
  id: z.uuid(),
  parque: z.object({ id: z.uuid(), nombre: z.string() }),
  entradaEn: instante,
  entradaDentro: z.boolean(),
  salidaEn: instante.nullable(),
  salidaDentro: z.boolean().nullable(),
});

/** RN-18. Solo las jornadas cerradas tienen. `minutos`: solo en llegadas tarde y salidas tempranas. */
export const esquemaIncidencia = z.object({
  tipo: z.enum(["llegada_tarde", "salida_temprana", "parque_distinto", "gps_impreciso"]),
  minutos: z.number().nullable(),
  detalle: z.string().nullable(),
});
const jornadaConIncidencias = esquemaJornada.extend({
  /** Las de las horas vigentes: las anteriores a un ajuste están en su historial. */
  incidencias: z.array(esquemaIncidencia),
  /** Un admin corrigió sus horas (RN-20). */
  ajustada: z.boolean(),
});

/** C4: de la más reciente a la más antigua. `siguiente` se manda tal cual en `antes` para pedir más; null si no hay más. */
export const esquemaCumplimiento = z.object({
  jornadas: z.array(
    jornadaConIncidencias.extend({
      empleado: z.object({ id: z.uuid(), nombre: z.string() }),
      /** El horario que tenía al entrar, o null si ese día no tenía. */
      programada: z.object({ entrada: instante, salida: instante }).nullable(),
      minutosExtra: z.number(),
      /** Se devuelve al ajustarla, para no pisar un cambio que no se vio. */
      version: z.string(),
    }),
  ),
  siguiente: z.string().nullable(),
});

/** C4: historial de una jornada, del ajuste más reciente al más antiguo. */
export const esquemaAjustes = z.object({
  empleado: z.string(),
  parque: z.string(),
  ajustes: z.array(
    z.object({
      id: z.uuid(),
      motivo: z.string(),
      autor: z.string(),
      creadoEn: instante,
      anterior: z.object({ entradaEn: instante, salidaEn: instante.nullable(), incidencias: z.array(esquemaIncidencia) }),
      nueva: z.object({ entradaEn: instante, salidaEn: instante.nullable() }),
    }),
  ),
});

/** B1. La jornada en curso no suma en los minutos. */
export const esquemaResumen = z.object({
  minutos: z.object({ hoy: z.number(), semana: z.number(), mes: z.number() }),
  actual: esquemaJornada.nullable(),
  ultimas: z.array(jornadaConIncidencias),
});

/** B3: centros a los que se pueden imputar horas en un lugar, primero el principal. */
export const esquemaCentrosHabilitados = z.array(z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() }));

/** B4: jornadas propias con horas extra sin solicitar, y el rango que se propone (RN-32). */
export const esquemaHorasDetectadas = z.array(
  z.object({
    id: z.uuid(),
    parque: z.object({ id: z.uuid(), nombre: z.string() }),
    entradaEn: instante,
    salidaEn: instante,
    inicio: instante,
    fin: instante,
  }),
);

const solicitudHoras = z.object({
  id: z.uuid(),
  inicio: instante,
  fin: instante,
  parque: z.object({ id: z.uuid(), nombre: z.string() }),
  centro: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() }),
  justificacion: z.string(),
  creadaEn: instante,
});

/** B5: horas extras pedidas por la persona. */
export const esquemaSolicitudHoras = solicitudHoras.extend({
  jornadaId: z.uuid().nullable(),
  estado: z.enum(["pendiente", "aprobada", "rechazada", "cancelada"]),
  comentario: z.string().nullable(),
});
export const esquemaSolicitudes = z.array(esquemaSolicitudHoras);

/** C1: bandeja del admin, con la jornada que respalda cada solicitud tal como está ahora (RN-26). */
export const esquemaSolicitudesPendientes = z.array(
  solicitudHoras.extend({
    empleado: z.object({ id: z.uuid(), nombre: z.string() }),
    jornada: esquemaJornada.nullable(),
  }),
);

/** C8: todas las solicitudes del periodo, de la más reciente a la más antigua. */
export const esquemaReporteHoras = z.array(
  z.object({
    id: z.uuid(),
    empleado: z.object({ id: z.uuid(), nombre: z.string() }),
    parque: z.object({ id: z.uuid(), nombre: z.string() }),
    centro: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() }),
    estado: z.enum(["pendiente", "aprobada", "rechazada", "cancelada"]),
    inicio: instante,
    fin: instante,
    revisor: z.string().nullable(),
  }),
);

/** B6 y C5: los días con turno, desde el lunes (1). Horas locales de la empresa, «HH:MM». */
export const esquemaHorario = z.array(
  z.object({
    dia: z.number(),
    entrada: z.string(),
    salida: z.string(),
    toleranciaEntrada: z.number(),
    toleranciaSalida: z.number(),
  }),
);

/** C4: personas activas que gestiona el admin, también él. */
export const esquemaEquipo = z.array(
  z.object({
    id: z.uuid(),
    nombre: z.string(),
    centro: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() }),
    diasConHorario: z.number(),
  }),
);

/** C9: una persona de la empresa, esté de alta o de baja. */
export const esquemaPersona = z.object({
  id: z.uuid(),
  nombre: z.string(),
  email: z.string(),
  rol,
  centro: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() }),
  activo: z.boolean(),
  /** De baja no podría marcar la salida: la tendría que cerrar un admin. */
  jornadaAbierta: z.boolean(),
});

export const esquemaPersonas = z.array(esquemaPersona);

/** C2: bandeja de altas del admin. */
export const esquemaAltasPendientes = z.array(
  z.object({ id: z.uuid(), email: z.string(), nombre: z.string(), puesto: z.string(), creadaEn: instante }),
);

/** C3: invitaciones sin aceptar, también las caducadas. */
export const esquemaInvitaciones = z.array(
  z.object({
    id: z.uuid(),
    email: z.string(),
    nombre: z.string(),
    rol,
    centroCostoId: z.uuid(),
    expiraEn: instante,
    caducada: z.boolean(),
  }),
);

/** Centros que gestiona el admin; el padre de la raíz de su alcance puede no estar en la lista. */
export const esquemaCentros = z.array(
  z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), padreId: z.uuid().nullable() }),
);

export const esquemaPuestos = z.array(z.object({ id: z.uuid(), nombre: z.string() }));

/** C7: lo que el admin puede cambiar de su empresa. */
export const esquemaEmpresa = z.object({ zonaHoraria: z.string(), precisionGpsMaxima: z.number() });

/**
 * RNF-14: lo que llega por GET /avisos. Solo dice qué cambió; los datos se
 * vuelven a pedir. `propio`: es algo de la persona, no de su equipo. `todo`:
 * pudieron perderse avisos.
 */
export const esquemaAviso = z.object({
  tema: z.enum(["altas", "centros", "empresa", "horarios", "jornadas", "parques", "personas", "solicitudes", "todo"]),
  propio: z.boolean(),
});

export type Aviso = z.infer<typeof esquemaAviso>;
export type Estado = z.infer<typeof esquemaEstado>;
export type MiSolicitud = z.infer<typeof esquemaMiSolicitud>;
export type MiAlta = z.infer<typeof esquemaMiAlta>;
export type InvitacionRecibida = z.infer<typeof esquemaInvitacionRecibida>;
export type MiPerfil = z.infer<typeof esquemaMiPerfil>;
export type Parque = z.infer<typeof esquemaParques>[number];
export type ParqueDeLaEmpresa = z.infer<typeof esquemaParqueEmpresa>;
export type CentroDelParque = ParqueDeLaEmpresa["centros"][number];
export type Jornada = z.infer<typeof esquemaJornada>;
export type Incidencia = z.infer<typeof esquemaIncidencia>;
export type Cumplimiento = z.infer<typeof esquemaCumplimiento>;
export type JornadaDelEquipo = Cumplimiento["jornadas"][number];
export type HistorialAjustes = z.infer<typeof esquemaAjustes>;
export type Ajuste = HistorialAjustes["ajustes"][number];
export type Resumen = z.infer<typeof esquemaResumen>;
export type CentroHabilitado = z.infer<typeof esquemaCentrosHabilitados>[number];
export type HorasDetectadas = z.infer<typeof esquemaHorasDetectadas>[number];
export type SolicitudHoras = z.infer<typeof esquemaSolicitudHoras>;
export type SolicitudPendiente = z.infer<typeof esquemaSolicitudesPendientes>[number];
export type HorasDelReporte = z.infer<typeof esquemaReporteHoras>[number];
export type Turno = z.infer<typeof esquemaHorario>[number];
export type PersonaDelEquipo = z.infer<typeof esquemaEquipo>[number];
export type Persona = z.infer<typeof esquemaPersona>;
export type AltaPendiente = z.infer<typeof esquemaAltasPendientes>[number];
export type InvitacionPendiente = z.infer<typeof esquemaInvitaciones>[number];
export type Centro = z.infer<typeof esquemaCentros>[number];
export type ConfiguracionEmpresa = z.infer<typeof esquemaEmpresa>;
export type Puesto = z.infer<typeof esquemaPuestos>[number];
