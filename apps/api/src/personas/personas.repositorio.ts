import type { Rol } from "@carrousel/esquemas";
import { Inject, Injectable } from "@nestjs/common";
import { BASE_DATOS, type BaseDatos, type Consultor } from "../base-datos/base-datos.js";
import { reglaIncumplida } from "../base-datos/errores-pg.js";
import { ErrorApi } from "../comun/error-api.js";
import type { CambiosPersona } from "./esquemas.js";

export interface Persona {
  id: string;
  nombre: string;
  email: string;
  rol: Rol;
  centro: { id: string; codigo: string; nombre: string };
  activo: boolean;
  jornadaAbierta: boolean;
}

/** Reglas de la base de datos que se explican a la persona. */
const ERROR_POR_REGLA: Partial<Record<string, () => ErrorApi>> = {
  persona_solo_superadmin: () => new ErrorApi(403, "SIN_PERMISO"),
  persona_propia: () => new ErrorApi(403, "PERSONA_PROPIA"),
  // El mismo error que si no existiera.
  persona_en_alcance: () => new ErrorApi(404, "NO_ENCONTRADO"),
  persona_centro_en_alcance: () => new ErrorApi(403, "CENTRO_NO_PERMITIDO"),
};

function traducir(error: unknown): never {
  throw ERROR_POR_REGLA[reglaIncumplida(error) ?? ""]?.() ?? error;
}

/** RLS solo deja ver las de la propia empresa. Sin `id`, todas. */
async function leer(c: Consultor, id: string | null): Promise<Persona[]> {
  const { rows } = await c.query<Persona>(
    `SELECT p.id, p.nombre_completo AS nombre, p.email, p.rol, p.activo,
            json_build_object('id', cc.id, 'codigo', cc.codigo, 'nombre', cc.nombre) AS centro,
            j.id IS NOT NULL AS "jornadaAbierta"
       FROM perfil p
       JOIN centro_costo cc ON cc.id = p.centro_costo_id
       LEFT JOIN jornada j ON j.empleado_id = p.id AND j.salida_en IS NULL
      WHERE $1::uuid IS NULL OR p.id = $1
      ORDER BY p.nombre_completo, p.id`,
    [id],
  );
  return rows;
}

/** C9. */
@Injectable()
export class PersonasRepositorio {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  listar(superadminId: string): Promise<Persona[]> {
    return this.db.enTransaccion(superadminId, (c) => leer(c, null));
  }

  cambiar(superadminId: string, personaId: string, { rol, centroCostoId, activo }: CambiosPersona): Promise<Persona> {
    return this.db
      .enTransaccion(superadminId, async (c) => {
        await c.query("SELECT app_persona_cambiar($1, $2, $3, $4)", [personaId, rol ?? null, centroCostoId ?? null, activo ?? null]);
        const [persona] = await leer(c, personaId);
        if (!persona) {
          throw new ErrorApi(404, "NO_ENCONTRADO");
        }
        return persona;
      })
      .catch(traducir);
  }
}
