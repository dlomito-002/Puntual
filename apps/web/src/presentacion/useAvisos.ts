import type { Aviso } from "@carrousel/esquemas";
import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { escucharAvisos } from "../datos/avisos.js";
import { CLAVE_MI_ALTA } from "./acceso/useMiAlta.js";
import {
  CLAVE_ALTAS,
  CLAVE_APROBACIONES,
  CLAVE_CUMPLIMIENTO,
  CLAVE_EMPRESA,
  CLAVE_PERSONAS,
  CLAVE_REPORTE,
} from "./admin/consultas.js";
import { CLAVE_ESTADO } from "./consultas.js";
import { CLAVE_MI_PERFIL } from "./cuenta/useMiPerfil.js";
import { CLAVE_HORARIOS, CLAVE_MI_HORARIO } from "./horarios/consultas.js";
import { CLAVE_DETECTADAS, CLAVE_SOLICITUDES } from "./horas-extras/consultas.js";
import { CLAVE_AJUSTES, CLAVE_RESUMEN } from "./jornadas/consultas.js";

/** Los avisos suelen llegar en grupo (un turno que termina): se juntan en una sola consulta. */
const AGRUPAR_MS = 300;

/** La clave vacía son todas las consultas. */
const TODAS: QueryKey = [];

/** Qué hay que volver a pedir con cada aviso. */
function clavesDe({ tema, propio }: Aviso): readonly QueryKey[] {
  switch (tema) {
    case "todo":
      return [TODAS];
    case "altas":
      // La propia: pudieron aprobarla, y entonces cambia la pantalla entera (A4).
      return propio ? [CLAVE_ESTADO, CLAVE_MI_ALTA] : [CLAVE_ALTAS];
    case "empresa":
      // La zona horaria va en el perfil, y de ella dependen los totales de horas y los días del reporte (RN-33).
      return [CLAVE_MI_PERFIL, CLAVE_RESUMEN, CLAVE_EMPRESA, CLAVE_REPORTE];
    case "horarios":
      // El propio de un admin también sale en la lista de su equipo.
      return propio ? [CLAVE_MI_HORARIO, CLAVE_HORARIOS] : [CLAVE_HORARIOS];
    case "jornadas":
      // Las del propio admin también salen en el cumplimiento de su equipo.
      return propio
        ? [CLAVE_RESUMEN, CLAVE_DETECTADAS, CLAVE_CUMPLIMIENTO, CLAVE_AJUSTES]
        : [CLAVE_CUMPLIMIENTO, CLAVE_AJUSTES, CLAVE_PERSONAS];
    case "centros":
      // Mover un centro cambia lo que ve cada admin de esa rama, y su nombre sale en casi todas las pantallas.
      return [TODAS];
    case "parques":
      // Un parque sale en casi todas las pantallas (marcar, solicitudes, jornadas del equipo, reportes) y cambia poco.
      return [TODAS];
    case "personas":
      // La propia: le cambiaron el rol, el centro o el acceso, y la sesión ya no vale (RP-03).
      // Las del equipo: alguien entra o sale de él, y con esa persona, todo lo suyo.
      return propio ? [CLAVE_ESTADO] : [TODAS];
    case "solicitudes":
      // Al resolverse una, la jornada que respaldaba puede volver a detectarse (RN-26).
      return propio ? [CLAVE_SOLICITUDES, CLAVE_DETECTADAS, CLAVE_REPORTE] : [CLAVE_APROBACIONES, CLAVE_REPORTE];
  }
}

/** RNF-14: mientras haya sesión, lo que está en pantalla se actualiza sin recargar. */
export function useAvisos(conSesion: boolean): void {
  const cliente = useQueryClient();
  useEffect(() => {
    if (!conSesion) {
      return;
    }
    let claves: readonly QueryKey[] = [];
    let espera: ReturnType<typeof setTimeout> | undefined;
    const refrescar = (): void => {
      const unicas = new Map(claves.map((clave) => [JSON.stringify(clave), clave]));
      claves = [];
      espera = undefined;
      for (const queryKey of unicas.has(JSON.stringify(TODAS)) ? [TODAS] : unicas.values()) {
        void cliente.invalidateQueries({ queryKey });
      }
    };
    const dejarDeEscuchar = escucharAvisos((aviso) => {
      claves = [...claves, ...clavesDe(aviso)];
      if (claves.length > 0) {
        espera ??= setTimeout(refrescar, AGRUPAR_MS);
      }
    });
    return () => {
      clearTimeout(espera);
      dejarDeEscuchar();
    };
  }, [cliente, conSesion]);
}
