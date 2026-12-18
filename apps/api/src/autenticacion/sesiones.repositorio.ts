import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import { hashDelToken } from "./token-sesion.js";
import type { EstadoAcceso, PerfilVigente, SesionValida } from "./decidir-acceso.js";

export interface EstadoDePeticion {
  estado: EstadoAcceso;
  perfil: PerfilVigente | null;
}

@Injectable()
export class SesionesRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  async validar(hash: Buffer): Promise<SesionValida | null> {
    return this.db.enTransaccion(null, async (c) => {
      const { rows } = await c.query<SesionValida>(
        `SELECT usuario_id AS "usuarioId", empresa_id AS "empresaId", rol, centro_costo_id AS "centroCostoId"
           FROM app_sesion_validar($1)`,
        [hash],
      );
      return rows[0] ?? null;
    });
  }

  async revocar(hash: Buffer): Promise<void> {
    await this.db.enTransaccion(null, (c) => c.query("SELECT app_sesion_revocar($1)", [hash]));
  }

  /** M3: una sesión anterior en el mismo navegador no queda viva tras entrar o salir. */
  async revocarCookie(valor: string | undefined): Promise<void> {
    const hash = valor ? hashDelToken(valor) : null;
    if (hash) {
      await this.revocar(hash);
    }
  }

  /** Estado de acceso y perfil vigente, leídos en la misma transacción. */
  async estadoDe(usuarioId: string): Promise<EstadoDePeticion> {
    return this.db.enTransaccion(usuarioId, async (c) => {
      const { rows: estado } = await c.query<{ estado: EstadoAcceso }>("SELECT app_estado_acceso() AS estado");
      const { rows: perfil } = await c.query<PerfilVigente>(
        `SELECT usuario_id AS "usuarioId", empresa_id AS "empresaId", rol, centro_costo_id AS "centroCostoId"
           FROM app_contexto()`,
      );
      return { estado: estado[0]?.estado ?? "sin_sesion", perfil: perfil[0] ?? null };
    });
  }
}
