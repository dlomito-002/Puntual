import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { Jornada } from "../jornadas/jornadas.repositorio.js";
import type { DatosSolicitud } from "./esquemas.js";

/** Solicitudes por página de la bandeja: el resto aparece al resolver las más antiguas. */
const BANDEJA_MAXIMA = 200;
/** Historial de la persona, de la más reciente a la más antigua. */
const HISTORIAL_MAXIMO = 100;

export interface Lugar {
  parque: { id: string; nombre: string };
  centro: { id: string; codigo: string; nombre: string };
}

/** Lo que ve quien la pidió (B5). */
export interface Solicitud extends Lugar {
  id: string;
  inicio: Date;
  fin: Date;
  jornadaId: string | null;
  justificacion: string;
  estado: "pendiente" | "aprobada" | "rechazada" | "cancelada";
  comentario: string | null;
  creadaEn: Date;
}

/** Lo que ve el admin para decidir (C1). */
export interface SolicitudPendiente extends Lugar {
  id: string;
  empleado: { id: string; nombre: string };
  inicio: Date;
  fin: Date;
  justificacion: string;
  creadaEn: Date;
  /** Tal como está ahora: un ajuste posterior pudo moverla (RN-26). */
  jornada: Jornada | null;
}

interface FilaLugar {
  parque_id: string;
  parque: string;
  centro_costo_id: string;
  centro_codigo: string;
  centro: string;
}

interface FilaSolicitud extends FilaLugar {
  id: string;
  inicio: Date;
  fin: Date;
  jornada_id: string | null;
  justificacion: string;
  estado: Solicitud["estado"];
  comentario_admin: string | null;
  creado_en: Date;
}

interface FilaPendiente extends FilaLugar {
  id: string;
  empleado_id: string;
  empleado: string;
  inicio: Date;
  fin: Date;
  justificacion: string;
  creado_en: Date;
  jornada_id: string | null;
  jornada_parque_id: string;
  jornada_parque: string;
  entrada_en: Date;
  entrada_dentro_geocerca: boolean;
  salida_en: Date | null;
  salida_dentro_geocerca: boolean | null;
}

const aLugar = (fila: FilaLugar): Lugar => ({
  parque: { id: fila.parque_id, nombre: fila.parque },
  centro: { id: fila.centro_costo_id, codigo: fila.centro_codigo, nombre: fila.centro },
});

const aSolicitud = (fila: FilaSolicitud): Solicitud => ({
  id: fila.id,
  inicio: fila.inicio,
  fin: fila.fin,
  ...aLugar(fila),
  jornadaId: fila.jornada_id,
  justificacion: fila.justificacion,
  estado: fila.estado,
  comentario: fila.comentario_admin,
  creadaEn: fila.creado_en,
});

const aPendiente = (fila: FilaPendiente): SolicitudPendiente => ({
  id: fila.id,
  empleado: { id: fila.empleado_id, nombre: fila.empleado },
  inicio: fila.inicio,
  fin: fila.fin,
  ...aLugar(fila),
  justificacion: fila.justificacion,
  creadaEn: fila.creado_en,
  jornada: fila.jornada_id
    ? {
        id: fila.jornada_id,
        parque: { id: fila.jornada_parque_id, nombre: fila.jornada_parque },
        entradaEn: fila.entrada_en,
        entradaDentro: fila.entrada_dentro_geocerca,
        salidaEn: fila.salida_en,
        salidaDentro: fila.salida_dentro_geocerca,
      }
    : null,
});

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  jornada_persona_activa: () => new ErrorApi(403, "ACCESO_BLOQUEADO"),
  solicitud_parque_en_alcance: () => new ErrorApi(403, "LUGAR_NO_PERMITIDO"),
  solicitud_centro_habilitado: () => new ErrorApi(400, "CENTRO_NO_HABILITADO"),
  solicitud_rango: () => new ErrorApi(400, "RANGO_INVALIDO"),
  solicitud_justificacion: () => new ErrorApi(400, "SOLICITUD_INVALIDA"),
  solicitud_jornada_valida: () => new ErrorApi(400, "JORNADA_NO_VALIDA"),
  solicitud_una_por_jornada: () => new ErrorApi(409, "JORNADA_YA_USADA"),
  solicitud_sin_solapes: () => new ErrorApi(409, "SOLICITUD_SOLAPADA"),
  solicitud_existe: () => new ErrorApi(404, "NO_ENCONTRADO"),
  solicitud_pendiente: () => new ErrorApi(409, "SOLICITUD_NO_PENDIENTE"),
  solicitud_solo_admin: () => new ErrorApi(403, "SIN_PERMISO"),
  solicitud_no_propia: () => new ErrorApi(403, "SOLICITUD_PROPIA"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

/** `elegidas` es SQL fijo de este archivo; los valores van siempre como parámetros. */
async function consultar(c: Consultor, elegidas: string, params: unknown[]): Promise<Solicitud[]> {
  const { rows } = await c.query<FilaSolicitud>(
    `WITH s AS MATERIALIZED (
       SELECT id, inicio, fin, parque_id, centro_costo_id, jornada_id, justificacion, estado, comentario_admin, creado_en
         FROM solicitud_horas_extras ${elegidas}
     )
     SELECT s.*, l.parque, l.centro_codigo, l.centro
       FROM s JOIN app_solicitudes_lugar(ARRAY(SELECT id FROM s)) l ON l.solicitud_id = s.id
      ORDER BY s.creado_en DESC, s.id`,
    params,
  );
  return rows.map(aSolicitud);
}

/** La base de datos decide quién solicita, qué puede solicitar y quién revisa. */
@Injectable()
export class SolicitudesRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  crear(usuarioId: string, datos: DatosSolicitud): Promise<Solicitud> {
    return this.db
      .enTransaccion(usuarioId, async (c) => {
        const { rows } = await c.query<{ id: string }>("SELECT app_solicitud_crear($1, $2, $3, $4, $5, $6) AS id", [
          datos.parqueId,
          datos.centroCostoId,
          datos.inicio,
          datos.fin,
          datos.justificacion,
          datos.jornadaId ?? null,
        ]);
        const [creada] = await consultar(c, "WHERE id = $1", [rows[0]?.id]);
        if (!creada) {
          throw new Error("app_solicitud_crear no dejó la solicitud");
        }
        return creada;
      })
      .catch(traducir);
  }

  /** Las propias, también para un admin, que por RLS ve además las de su equipo. */
  mias(usuarioId: string): Promise<Solicitud[]> {
    return this.db.enTransaccion(usuarioId, (c) =>
      consultar(c, "WHERE empleado_id = $1 ORDER BY creado_en DESC, id LIMIT $2", [usuarioId, HISTORIAL_MAXIMO]),
    );
  }

  /** Las que puede revisar: pendientes de su subárbol (RLS), menos las suyas (RN-28). */
  pendientes(adminId: string): Promise<SolicitudPendiente[]> {
    return this.db.enTransaccion(adminId, async (c) => {
      const { rows } = await c.query<FilaPendiente>(
        `WITH s AS MATERIALIZED (
           SELECT * FROM solicitud_horas_extras
            -- La empresa ya la acota RLS; aquí permite usar el índice de la bandeja.
            WHERE estado = 'pendiente' AND empleado_id <> $1 AND empresa_id = (SELECT empresa_id FROM app_contexto())
            ORDER BY creado_en, id LIMIT $2
         )
         SELECT s.id, s.empleado_id, p.nombre_completo AS empleado, s.inicio, s.fin, s.justificacion, s.creado_en,
                s.parque_id, s.centro_costo_id, l.parque, l.centro_codigo, l.centro,
                j.id AS jornada_id, j.parque_id AS jornada_parque_id, app_jornada_parque(j.id) AS jornada_parque,
                j.entrada_en, j.entrada_dentro_geocerca, j.salida_en, j.salida_dentro_geocerca
           FROM s
           JOIN app_solicitudes_lugar(ARRAY(SELECT id FROM s)) l ON l.solicitud_id = s.id
           JOIN perfil p ON p.id = s.empleado_id
           LEFT JOIN jornada j ON j.id = s.jornada_id
          ORDER BY s.creado_en, s.id`,
        [adminId, BANDEJA_MAXIMA],
      );
      return rows.map(aPendiente);
    });
  }

  async cancelar(usuarioId: string, id: string): Promise<void> {
    await this.db.enTransaccion(usuarioId, (c) => c.query("SELECT app_solicitud_cancelar($1)", [id])).catch(traducir);
  }

  async revisar(adminId: string, id: string, decision: "aprobada" | "rechazada", comentario: string | null): Promise<void> {
    await this.db
      .enTransaccion(adminId, (c) => c.query("SELECT app_solicitud_revisar($1, $2, $3)", [id, decision, comentario]))
      .catch(traducir);
  }
}
