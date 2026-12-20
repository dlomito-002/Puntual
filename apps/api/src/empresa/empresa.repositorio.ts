import { esZonaHoraria } from "@carrousel/dominio";
import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { CambiosEmpresa } from "./esquemas.js";

export interface ConfiguracionEmpresa {
  zonaHoraria: string;
  precisionGpsMaxima: number;
}

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  empresa_solo_superadmin: () => new ErrorApi(403, "SIN_PERMISO"),
  empresa_zona_horaria_valida: () => new ErrorApi(400, "ZONA_INVALIDA"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

/** RLS solo deja ver la propia. */
async function leer(c: Consultor): Promise<ConfiguracionEmpresa> {
  const { rows } = await c.query<ConfiguracionEmpresa>(
    `SELECT zona_horaria AS "zonaHoraria", gps_precision_maxima_metros AS "precisionGpsMaxima" FROM empresa`,
  );
  const [empresa] = rows;
  if (!empresa) {
    throw new ErrorApi(403, "ACCESO_BLOQUEADO");
  }
  return empresa;
}

/** C7. */
@Injectable()
export class EmpresaRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  consultar(superadminId: string): Promise<ConfiguracionEmpresa> {
    return this.db.enTransaccion(superadminId, leer);
  }

  async configurar(superadminId: string, { zonaHoraria, precisionGpsMaxima }: CambiosEmpresa): Promise<ConfiguracionEmpresa> {
    // Postgres comprueba la suya, pero la API y la app calculan con Intl: tienen que admitirla los dos.
    if (zonaHoraria !== undefined && !esZonaHoraria(zonaHoraria)) {
      throw new ErrorApi(400, "ZONA_INVALIDA");
    }
    return this.db
      .enTransaccion(superadminId, async (c) => {
        await c.query("SELECT app_empresa_configurar($1, $2)", [zonaHoraria ?? null, precisionGpsMaxima ?? null]);
        return leer(c);
      })
      .catch(traducir);
  }
}
