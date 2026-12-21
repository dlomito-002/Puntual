import type { ParqueDeLaEmpresa } from "@carrousel/esquemas";
import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";
import { codigoDe, reglaIncumplida, VIOLACION_UNICA } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { CambiosParque, DatosParque } from "./esquemas.js";

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  parque_solo_superadmin: () => new ErrorApi(403, "SIN_PERMISO"),
  // El mismo error que si no existiera.
  parque_en_alcance: () => new ErrorApi(404, "NO_ENCONTRADO"),
  parque_centro_en_alcance: () => new ErrorApi(403, "CENTRO_NO_PERMITIDO"),
  parque_centro_principal_activo: () => new ErrorApi(409, "CENTRO_PRINCIPAL"),
};

function traducir(error: unknown): never {
  const restriccion = (error as { constraint?: unknown } | null)?.constraint;
  if (codigoDe(error) === VIOLACION_UNICA && restriccion === "parque_empresa_id_codigo_key") {
    throw new ErrorApi(409, "PARQUE_CODIGO_REPETIDO");
  }
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

/** RLS solo deja ver los de la propia empresa (al super admin, todos). Sin `id`, todos. */
async function leer(c: Consultor, id: string | null): Promise<ParqueDeLaEmpresa[]> {
  const { rows } = await c.query<ParqueDeLaEmpresa>(
    `SELECT p.id, p.codigo, p.nombre, p.direccion, p.latitud::float8 AS latitud, p.longitud::float8 AS longitud,
            p.radio_metros AS "radioMetros", p.activo,
            (SELECT json_agg(json_build_object('id', cc.id, 'codigo', cc.codigo, 'nombre', cc.nombre,
                                               'principal', pc.principal, 'activo', pc.activo)
                             ORDER BY pc.principal DESC, cc.nombre, cc.id)
               FROM parque_centro pc JOIN centro_costo cc ON cc.id = pc.centro_costo_id
              WHERE pc.parque_id = p.id) AS centros
       FROM parque p
      WHERE $1::uuid IS NULL OR p.id = $1
      ORDER BY p.nombre, p.id`,
    [id],
  );
  return rows;
}

async function leerUno(c: Consultor, id: string): Promise<ParqueDeLaEmpresa> {
  const [parque] = await leer(c, id);
  if (!parque) {
    throw new ErrorApi(404, "NO_ENCONTRADO");
  }
  return parque;
}

/** C6: parques de la empresa y sus centros de costo. */
@Injectable()
export class ParquesEmpresaRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  listar(superadminId: string): Promise<ParqueDeLaEmpresa[]> {
    return this.db.enTransaccion(superadminId, (c) => leer(c, null));
  }

  crear(superadminId: string, { codigo, nombre, direccion, latitud, longitud, radioMetros, centroCostoId }: DatosParque) {
    return this.escribir(superadminId, async (c) => {
      const { rows } = await c.query<{ id: string }>("SELECT app_parque_crear($1, $2, $3, $4, $5, $6, $7) AS id", [
        codigo,
        nombre,
        direccion ?? null,
        latitud,
        longitud,
        radioMetros,
        centroCostoId,
      ]);
      return rows[0]?.id ?? "";
    });
  }

  editar(superadminId: string, parqueId: string, cambios: CambiosParque): Promise<ParqueDeLaEmpresa> {
    const { codigo, nombre, direccion, latitud, longitud, radioMetros, centroCostoId, activo } = cambios;
    return this.escribir(superadminId, async (c) => {
      await c.query("SELECT app_parque_editar($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
        parqueId,
        codigo ?? null,
        nombre ?? null,
        direccion ?? null,
        latitud ?? null,
        longitud ?? null,
        radioMetros ?? null,
        centroCostoId ?? null,
        activo ?? null,
      ]);
      return parqueId;
    });
  }

  cambiarCentro(superadminId: string, parqueId: string, centroId: string, activo: boolean): Promise<ParqueDeLaEmpresa> {
    return this.escribir(superadminId, async (c) => {
      await c.query("SELECT app_parque_centro_cambiar($1, $2, $3)", [parqueId, centroId, activo]);
      return parqueId;
    });
  }

  /** Escribe y devuelve el parque como queda, en la misma transacción. */
  private escribir(superadminId: string, accion: (c: Consultor) => Promise<string>): Promise<ParqueDeLaEmpresa> {
    return this.db.enTransaccion(superadminId, async (c) => leerUno(c, await accion(c))).catch(traducir);
  }
}
