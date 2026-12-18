import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  verificacion_sesion_vigente: () => new ErrorApi(401, "SESION_INVALIDA"),
  verificacion_vigente: () => new ErrorApi(400, "ENLACE_INVALIDO"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

@Injectable()
export class VerificacionRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  /** Guarda un enlace y devuelve a qué correo enviarlo, o null si ya está confirmado. */
  emitir(cuentaId: string, hashToken: Buffer, hashSesion: Buffer): Promise<string | null> {
    return this.db
      .enTransaccion(cuentaId, async (c) => {
        const { rows } = await c.query<{ correo: string | null }>("SELECT app_verificacion_emitir($1, $2) AS correo", [
          hashToken,
          hashSesion,
        ]);
        return rows[0]?.correo ?? null;
      })
      .catch(traducir);
  }

  async confirmar(cuentaId: string, hashToken: Buffer, hashSesion: Buffer): Promise<void> {
    await this.db
      .enTransaccion(cuentaId, (c) => c.query("SELECT app_verificacion_confirmar($1, $2)", [hashToken, hashSesion]))
      .catch(traducir);
  }
}
