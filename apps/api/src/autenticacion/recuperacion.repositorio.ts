import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos } from "../base-datos/base-datos.js";

export interface CuentaRestablecida {
  id: string;
  email: string;
}

/** A3: enlaces de recuperación, siempre por funciones acotadas de la base de datos. */
@Injectable()
export class RecuperacionRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  /** Guarda el hash del token si el correo tiene cuenta. Devuelve si lo guardó. */
  async emitir(email: string, hashToken: Buffer, minutos: number): Promise<boolean> {
    return this.db.enTransaccion(null, async (c) => {
      const { rows } = await c.query<{ emitido: boolean }>(
        "SELECT app_recuperacion_emitir($1, $2, make_interval(mins => $3)) AS emitido",
        [email, hashToken, minutos],
      );
      return rows[0]?.emitido === true;
    });
  }

  /** Gasta el enlace y fija la contraseña. Null si el enlace no existe o caducó. */
  async consumir(hashToken: Buffer, contrasenaHash: string): Promise<CuentaRestablecida | null> {
    return this.db.enTransaccion(null, async (c) => {
      const { rows } = await c.query<CuentaRestablecida>(
        "SELECT id, email FROM app_recuperacion_consumir($1, $2)",
        [hashToken, contrasenaHash],
      );
      return rows[0] ?? null;
    });
  }
}
