import { Inject, Injectable } from "@nestjs/common";
import { crearSesion } from "../autenticacion/cuentas.repositorio.js";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";
import type { IdentidadGoogle } from "./proveedor.js";

type Resultado = "existente" | "creada" | "vinculada" | "recuperada" | "no_vinculable";

interface CuentaIdentificada {
  usuarioId: string;
  hashVigente: string | null;
  resultado: Exclude<Resultado, "no_vinculable">;
}

export interface AccesoGoogle {
  resultado: CuentaIdentificada["resultado"];
  expiraEn: Date;
}

async function identificar(c: Consultor, identidad: IdentidadGoogle): Promise<CuentaIdentificada | null> {
  const { rows } = await c.query<{ usuarioId: string | null; hashVigente: string | null; resultado: Resultado }>(
    `SELECT usuario_id AS "usuarioId", hash_vigente AS "hashVigente", resultado
       FROM app_google_entrar($1, $2, $3, $4)`,
    [identidad.sujeto, identidad.email, identidad.nombre, identidad.autoritativo],
  );
  const [fila] = rows;
  if (!fila?.usuarioId || fila.resultado === "no_vinculable") {
    return null;
  }
  return { usuarioId: fila.usuarioId, hashVigente: fila.hashVigente, resultado: fila.resultado };
}

/** A1 con Google. Identificar y abrir sesión van en la misma transacción. */
@Injectable()
export class GoogleRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  /** Web: abre la sesión. Null si la identidad no se puede enlazar a la cuenta de ese correo. */
  iniciarSesion(identidad: IdentidadGoogle, hashToken: Buffer, horas: number): Promise<AccesoGoogle | null> {
    return this.db.enTransaccion(null, async (c) => {
      const cuenta = await identificar(c, identidad);
      if (!cuenta) {
        return null;
      }
      const expiraEn = await crearSesion(c, hashToken, cuenta.usuarioId, horas, cuenta.hashVigente);
      return { resultado: cuenta.resultado, expiraEn };
    });
  }

  /** App móvil: deja un código de un solo uso ligado al reto PKCE. */
  emitirCodigo(identidad: IdentidadGoogle, hashCodigo: Buffer, reto: Buffer): Promise<CuentaIdentificada["resultado"] | null> {
    return this.db.enTransaccion(null, async (c) => {
      const cuenta = await identificar(c, identidad);
      if (!cuenta) {
        return null;
      }
      await c.query("SELECT app_codigo_acceso_crear($1, $2, $3)", [hashCodigo, cuenta.usuarioId, reto]);
      return cuenta.resultado;
    });
  }

  /** App móvil: cambia el código por una sesión. Null si no vale (y queda gastado). */
  canjearCodigo(hashCodigo: Buffer, reto: Buffer, hashToken: Buffer, horas: number): Promise<Date | null> {
    return this.db.enTransaccion(null, async (c) => {
      const { rows } = await c.query<{ usuarioId: string; hashVigente: string | null }>(
        `SELECT usuario_id AS "usuarioId", hash_vigente AS "hashVigente" FROM app_codigo_acceso_canjear($1, $2)`,
        [hashCodigo, reto],
      );
      const [cuenta] = rows;
      return cuenta ? crearSesion(c, hashToken, cuenta.usuarioId, horas, cuenta.hashVigente) : null;
    });
  }
}
