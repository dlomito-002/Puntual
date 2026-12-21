import type { Empresa } from "./importar.js";
import type { Paso, Plan } from "./plan.js";

interface Importado {
  readonly ok: true;
  readonly empresa: Empresa;
  readonly plan: Plan;
  readonly aplicado: boolean;
}

const centros = (n: number): string => `${n} ${n === 1 ? "centro" : "centros"}`;
const donde = (codigo: string | null): string => (codigo === null ? "la raíz" : codigo);

function linea(paso: Paso): string {
  if (paso.tipo === "crear") {
    return `  + ${paso.codigo} «${paso.nombre}», ${paso.padre === null ? "como raíz" : `bajo ${paso.padre}`}`;
  }
  const cambios = [
    paso.nombre && `«${paso.nombre.antes}» → «${paso.nombre.despues}»`,
    paso.padre && `pasa de ${donde(paso.padre.antes)} a ${donde(paso.padre.despues)}`,
  ].filter(Boolean);
  return `  ~ ${paso.codigo}: ${cambios.join("; ")}`;
}

function seccion(titulo: string, pasos: readonly Paso[]): string[] {
  return pasos.length === 0 ? [] : [`${titulo} ${centros(pasos.length)}:`, ...pasos.map(linea)];
}

/** Lo que hizo, o haría, la carga, en el orden en que se hace: cada padre antes que sus hijos. */
export function informe({ empresa, plan, aplicado }: Importado): string[] {
  const cabecera = `Empresa: ${empresa.nombre} (${empresa.codigo})${empresa.activa ? "" : ", desactivada"}`;
  const ausentes =
    plan.ausentes.length === 0
      ? []
      : [`No vienen en el archivo y se quedan como están: ${centros(plan.ausentes.length)}.`, ...plan.ausentes.map((c) => `  · ${c.codigo} «${c.nombre}»`)];
  if (plan.pasos.length === 0) {
    const iguales = plan.sinCambios === 1 ? "el centro del archivo ya está así" : `los ${plan.sinCambios} centros del archivo ya están así`;
    return [cabecera, `Nada que cambiar: ${iguales}.`, ...ausentes];
  }
  return [
    cabecera,
    ...seccion("Crea", plan.pasos.filter((paso) => paso.tipo === "crear")),
    ...seccion("Cambia", plan.pasos.filter((paso) => paso.tipo === "cambiar")),
    ...(plan.sinCambios > 0 ? [`Sin cambios: ${plan.sinCambios}.`] : []),
    ...ausentes,
    aplicado ? "Guardado." : "Simulación: no se ha guardado nada. Para guardarlo, repite con --aplicar.",
  ];
}
