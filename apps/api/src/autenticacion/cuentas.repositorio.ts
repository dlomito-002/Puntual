import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";

const VIOLACION_UNICA = "23505";
const VIOLACION_CHECK = "23514";

export interface Credenciales {
  id: string;
  contrasenaHash: string | null;
}

/** La contraseña cambió entre verificarla y crear la sesión (carrera con un restablecimiento). */
export class CredencialCambiada extends Error {
  constructor() {
    super("la credencial verificada ya no es la vigente");
    this.name = "CredencialCambiada";
  }
}

const restriccionDe = (error: unknown): unknown =>
  typeof error === "object" && error !== null ? (error as { constraint?: unknown }).constraint : undefined;

export type ResultadoRegistro =
  | { tipo: "creada"; id: string; expiraEn: Date }
  | { tipo: "correo_en_uso" }
  /** El correo pasó la normalización de la API pero no la de la base de datos (Unicode raro). */
  | { tipo: "correo_invalido" };

const codigoDe = (error: unknown): unknown =>
  typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;

function traducirCredencial(error: unknown): never {
  const cambiada = codigoDe(error) === VIOLACION_CHECK && restriccionDe(error) === "sesion_credencial_vigente";
  throw cambiada ? new CredencialCambiada() : error;
}

/** Crea la sesión solo si `hashVerificado` sigue siendo la contraseña vigente de la cuenta. */
export async function crearSesion(
  c: Consultor,
  hashToken: Buffer,
  usuarioId: string,
  horas: number,
  hashVerificado: string | null,
): Promise<Date> {
  const { rows } = await c.query<{ expira: Date }>(
    "SELECT app_sesion_crear($1, $2, make_interval(hours => $3), $4) AS expira",
    [hashToken, usuarioId, horas, hashVerificado],
  );
  const [fila] = rows;
  if (!fila) {
    throw new Error("app_sesion_crear no devolvió la caducidad");
  }
  return fila.expira;
}

/** Acceso a cuentas, siempre por funciones acotadas de la base de datos. */
@Injectable()
export class CuentasRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  /** A2: crea la cuenta y su primera sesión en la misma transacción. */
  async registrar(
    email: string,
    nombre: string,
    contrasenaHash: string,
    hashToken: Buffer,
    horas: number,
  ): Promise<ResultadoRegistro> {
    try {
      return await this.db.enTransaccion(null, async (c) => {
        const { rows } = await c.query<{ id: string }>("SELECT app_cuenta_crear($1, $2, $3) AS id", [
          email,
          nombre,
          contrasenaHash,
        ]);
        const id = rows[0]?.id;
        if (!id) {
          throw new Error("app_cuenta_crear no devolvió el id");
        }
        return { tipo: "creada" as const, id, expiraEn: await crearSesion(c, hashToken, id, horas, contrasenaHash) };
      });
    } catch (error) {
      if (codigoDe(error) === VIOLACION_UNICA) {
        return { tipo: "correo_en_uso" };
      }
      if (codigoDe(error) === VIOLACION_CHECK) {
        return { tipo: "correo_invalido" };
      }
      throw error;
    }
  }

  async credenciales(email: string): Promise<Credenciales | null> {
    return this.db.enTransaccion(null, async (c) => {
      const { rows } = await c.query<Credenciales>(
        `SELECT id, contrasena_hash AS "contrasenaHash" FROM app_cuenta_credenciales($1)`,
        [email],
      );
      return rows[0] ?? null;
    });
  }

  /** Lanza CredencialCambiada si la contraseña cambió después de verificarla. */
  async iniciarSesion(hashToken: Buffer, usuarioId: string, horas: number, hashVerificado: string): Promise<Date> {
    return this.db
      .enTransaccion(null, (c) => crearSesion(c, hashToken, usuarioId, horas, hashVerificado))
      .catch(traducirCredencial);
  }

  async miContrasenaHash(usuarioId: string): Promise<string | null> {
    return this.db.enTransaccion(usuarioId, async (c) => {
      const { rows } = await c.query<{ hash: string | null }>("SELECT app_mi_contrasena_hash() AS hash");
      return rows[0]?.hash ?? null;
    });
  }

  /** A3: cierra las otras sesiones. Lanza CredencialCambiada si la sesión o la contraseña verificada ya no valen. */
  async cambiarMiContrasena(
    usuarioId: string,
    nuevoHash: string,
    conservar: Buffer,
    hashVerificado: string,
  ): Promise<void> {
    await this.db
      .enTransaccion(usuarioId, (c) =>
        c.query("SELECT app_cambiar_mi_contrasena($1, $2, $3)", [nuevoHash, conservar, hashVerificado]),
      )
      .catch(traducirCredencial);
  }
}
