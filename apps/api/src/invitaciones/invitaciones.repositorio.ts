import type { Rol } from "@carrousel/esquemas";
import { Inject, Injectable } from "@nestjs/common";
import { crearSesion } from "../autenticacion/cuentas.repositorio.js";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { DatosInvitacion } from "./esquemas.js";

export interface InvitacionCreada {
  id: string;
  expira: Date;
  empresa: string;
}

export interface InvitacionPendiente {
  id: string;
  email: string;
  nombre: string;
  rol: Rol;
  centroCostoId: string;
  expiraEn: Date;
  caducada: boolean;
}

export interface InvitacionRecibida {
  empresa: string;
  email: string;
  nombre: string;
  rol: Rol;
  requiereContrasena: boolean;
}

export interface InvitacionAceptada {
  email: string;
  cuentaPrevia: boolean;
  expiraEn: Date;
}

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  invitacion_solo_admin: () => new ErrorApi(403, "SIN_PERMISO"),
  invitacion_solo_superadmin: () => new ErrorApi(403, "SIN_PERMISO"),
  invitacion_centro_en_alcance: () => new ErrorApi(403, "CENTRO_NO_PERMITIDO"),
  invitacion_perfil_existente: () => new ErrorApi(409, "PERFIL_EXISTENTE"),
  invitacion_email_normalizado: () => new ErrorApi(400, "SOLICITUD_INVALIDA"),
  invitacion_vigente: () => new ErrorApi(400, "ENLACE_INVALIDO"),
  invitacion_contrasena_requerida: () => new ErrorApi(400, "CONTRASENA_REQUERIDA"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

/** C3: la base de datos decide el alcance a partir de la persona en curso. */
@Injectable()
export class InvitacionesRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  crear(adminId: string, datos: DatosInvitacion, hashToken: Buffer): Promise<InvitacionCreada> {
    return this.db
      .enTransaccion(adminId, async (c) => {
        const { rows } = await c.query<InvitacionCreada>(
          "SELECT id, expira, empresa FROM app_invitacion_crear($1, $2, $3, $4, $5)",
          [datos.email, datos.nombre, datos.rol, datos.centroCostoId, hashToken],
        );
        const [fila] = rows;
        if (!fila) {
          throw new Error("app_invitacion_crear no devolvió la invitación");
        }
        return fila;
      })
      .catch(traducir);
  }

  /** Pendientes del alcance del admin (RLS), también las caducadas, para poder reenviarlas. */
  pendientes(adminId: string): Promise<InvitacionPendiente[]> {
    return this.db.enTransaccion(adminId, async (c) => {
      const { rows } = await c.query<InvitacionPendiente>(
        `SELECT id, email, nombre, rol, centro_costo_id AS "centroCostoId", expira_en AS "expiraEn",
                expira_en <= now() AS caducada
           FROM invitacion WHERE aceptada_en IS NULL ORDER BY creado_en DESC, id`,
      );
      return rows;
    });
  }

  async anular(adminId: string, id: string): Promise<boolean> {
    return this.db.enTransaccion(adminId, async (c) => {
      const { rows } = await c.query<{ anulada: boolean }>("SELECT app_invitacion_anular($1) AS anulada", [id]);
      return rows[0]?.anulada === true;
    });
  }

  async consultar(hashToken: Buffer): Promise<InvitacionRecibida | null> {
    return this.db.enTransaccion(null, async (c) => {
      const { rows } = await c.query<InvitacionRecibida>(
        `SELECT empresa, email, nombre, rol, requiere_contrasena AS "requiereContrasena"
           FROM app_invitacion_consultar($1)`,
        [hashToken],
      );
      return rows[0] ?? null;
    });
  }

  /** Cuenta, perfil y sesión en la misma transacción. */
  aceptar(hashInvitacion: Buffer, contrasenaHash: string | null, hashToken: Buffer, horas: number): Promise<InvitacionAceptada> {
    return this.db
      .enTransaccion(null, async (c) => {
        const { rows } = await c.query<{ id: string; hash: string | null; cuentaPrevia: boolean; email: string }>(
          `SELECT a.usuario_id AS id, a.hash_vigente AS hash, a.cuenta_previa AS "cuentaPrevia", a.email
             FROM app_invitacion_aceptar($1, $2) a`,
          [hashInvitacion, contrasenaHash],
        );
        const [cuenta] = rows;
        if (!cuenta) {
          throw new Error("app_invitacion_aceptar no devolvió la cuenta");
        }
        const expiraEn = await crearSesion(c, hashToken, cuenta.id, horas, cuenta.hash);
        return { email: cuenta.email, cuentaPrevia: cuenta.cuentaPrevia, expiraEn };
      })
      .catch(traducir);
  }
}
