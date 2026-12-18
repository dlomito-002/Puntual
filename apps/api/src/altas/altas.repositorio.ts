import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { DatosAlta, DatosAprobacion } from "./esquemas.js";

/** Solicitudes por página de la bandeja: el resto aparece al resolver las más antiguas. */
const BANDEJA_MAXIMA = 200;

/** Lo que ve quien la envió (A4). */
export interface MiSolicitud {
  id: string;
  estado: "pendiente" | "aprobado" | "rechazado";
  nombre: string;
  puesto: string;
  motivoRechazo: string | null;
  creadaEn: Date;
}

/** Lo que ve el admin (C2). */
export interface AltaPendiente {
  id: string;
  email: string;
  /** false: nadie ha demostrado que ese correo sea de quien pide el alta. */
  emailVerificado: boolean;
  nombre: string;
  puesto: string;
  creadaEn: Date;
}

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  alta_sesion_vigente: () => new ErrorApi(401, "SESION_INVALIDA"),
  alta_sin_perfil: () => new ErrorApi(409, "YA_TIENES_PERFIL"),
  alta_codigo_empresa: () => new ErrorApi(400, "CODIGO_EMPRESA_INVALIDO"),
  alta_solo_admin: () => new ErrorApi(403, "SIN_PERMISO"),
  alta_centro_en_alcance: () => new ErrorApi(403, "CENTRO_NO_PERMITIDO"),
  alta_puesto_valido: () => new ErrorApi(400, "PUESTO_INVALIDO"),
  alta_pendiente: () => new ErrorApi(409, "ALTA_NO_PENDIENTE"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

async function ultimaDe(c: Consultor, cuentaId: string): Promise<MiSolicitud | null> {
  const { rows } = await c.query<MiSolicitud>(
    `SELECT id, estado, nombre_completo AS nombre, puesto, motivo_rechazo AS "motivoRechazo", creado_en AS "creadaEn"
       FROM registro_pendiente WHERE cuenta_id = $1 ORDER BY creado_en DESC LIMIT 1`,
    [cuentaId],
  );
  return rows[0] ?? null;
}

@Injectable()
export class AltasRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  solicitar(cuentaId: string, datos: DatosAlta, hashSesion: Buffer): Promise<MiSolicitud> {
    return this.db
      .enTransaccion(cuentaId, async (c) => {
        await c.query("SELECT app_alta_solicitar($1, $2, $3, $4)", [
          datos.codigoEmpresa,
          datos.nombre,
          datos.puesto,
          hashSesion,
        ]);
        const solicitud = await ultimaDe(c, cuentaId);
        if (!solicitud) {
          throw new Error("app_alta_solicitar no dejó la solicitud");
        }
        return solicitud;
      })
      .catch(traducir);
  }

  ultima(cuentaId: string): Promise<MiSolicitud | null> {
    return this.db.enTransaccion(cuentaId, (c) => ultimaDe(c, cuentaId));
  }

  /** Pendientes de la empresa del admin (RLS). */
  pendientes(adminId: string): Promise<AltaPendiente[]> {
    return this.db.enTransaccion(adminId, async (c) => {
      const { rows } = await c.query<AltaPendiente>(
        `SELECT id, email, email_verificado AS "emailVerificado", nombre_completo AS nombre, puesto, creado_en AS "creadaEn"
           FROM registro_pendiente WHERE estado = 'pendiente' ORDER BY creado_en, id LIMIT $1`,
        [BANDEJA_MAXIMA],
      );
      return rows;
    });
  }

  async aprobar(adminId: string, id: string, datos: DatosAprobacion): Promise<void> {
    await this.db
      .enTransaccion(adminId, (c) =>
        c.query("SELECT app_alta_aprobar($1, $2, $3)", [id, datos.centroCostoId, datos.puestoId ?? null]),
      )
      .catch(traducir);
  }

  async rechazar(adminId: string, id: string, motivo: string): Promise<void> {
    await this.db
      .enTransaccion(adminId, (c) => c.query("SELECT app_alta_rechazar($1, $2)", [id, motivo]))
      .catch(traducir);
  }
}
