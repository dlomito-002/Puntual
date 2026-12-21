import type { FilaCentro } from "./csv.js";

/** 31 ancestros y el propio centro, como `centro_costo_profundidad_maxima()` en la base de datos (RN-02). */
export const PROFUNDIDAD_MAXIMA = 32;

/** Un centro que ya está en la empresa. `padre` es el código de su padre. */
export interface CentroExistente {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly padre: string | null;
}

export interface Diferencia<T> {
  readonly antes: T;
  readonly despues: T;
}

export type Paso =
  | { readonly tipo: "crear"; readonly linea: number; readonly codigo: string; readonly nombre: string; readonly padre: string | null }
  | {
      readonly tipo: "cambiar";
      readonly linea: number;
      readonly id: string;
      readonly codigo: string;
      readonly nombre: Diferencia<string> | null;
      readonly padre: Diferencia<string | null> | null;
    };

/**
 * Los pasos van en orden: cada padre queda en su sitio antes de colgarle un hijo. Al mover un centro
 * se lleva a sus descendientes de ese momento; si alguno se va a otra rama después y por el camino
 * pasara de 32 niveles, la base de datos rechaza la carga entera (RN-02) y no se guarda nada.
 */
export interface Plan {
  readonly pasos: readonly Paso[];
  readonly sinCambios: number;
  readonly ausentes: readonly CentroExistente[];
}

export type ResultadoPlan = { readonly ok: true; readonly plan: Plan } | { readonly ok: false; readonly errores: readonly string[] };

/** Un centro del árbol que quedará: lo del archivo manda sobre lo que ya había. */
interface Nodo {
  readonly codigo: string;
  readonly padre: string | null;
  readonly fila: FilaCentro | undefined;
}

/** El código no distingue mayúsculas (citext). */
const clave = (codigo: string): string => codigo.toLowerCase();
const claveOpcional = (codigo: string | null): string | null => (codigo === null ? null : clave(codigo));

function repetidos(filas: readonly FilaCentro[]): string[] {
  const primeras = new Map<string, FilaCentro>();
  return filas.flatMap((fila) => {
    const primera = primeras.get(clave(fila.codigo));
    if (primera) {
      return [`Líneas ${primera.linea} y ${fila.linea}: el código ${primera.codigo} está repetido.`];
    }
    primeras.set(clave(fila.codigo), fila);
    return [];
  });
}

function arbolFinal(filas: readonly FilaCentro[], existentes: ReadonlyMap<string, CentroExistente>): Map<string, Nodo> {
  const nodos = new Map<string, Nodo>();
  for (const [codigo, centro] of existentes) {
    nodos.set(codigo, { codigo: centro.codigo, padre: claveOpcional(centro.padre), fila: undefined });
  }
  for (const fila of filas) {
    const codigo = existentes.get(clave(fila.codigo))?.codigo ?? fila.codigo;
    nodos.set(clave(fila.codigo), { codigo, padre: claveOpcional(fila.padre), fila });
  }
  return nodos;
}

function padresInvalidos(filas: readonly FilaCentro[], nodos: ReadonlyMap<string, Nodo>): string[] {
  return filas.flatMap((fila) => {
    if (fila.padre === null) {
      return [];
    }
    if (clave(fila.padre) === clave(fila.codigo)) {
      return [`Línea ${fila.linea}: ${fila.codigo} no puede ser su propio padre (RN-02).`];
    }
    return nodos.has(clave(fila.padre)) ? [] : [`Línea ${fila.linea}: el padre ${fila.padre} no está en el archivo ni en la empresa.`];
  });
}

/** Lo del archivo primero, en su orden, para que los mensajes salgan en el orden en que se leen. */
const enOrden = (nodos: ReadonlyMap<string, Nodo>): string[] =>
  [...nodos.keys()].sort((a, b) => (nodos.get(a)?.fila?.linea ?? Infinity) - (nodos.get(b)?.fila?.linea ?? Infinity));

function ciclos(nodos: ReadonlyMap<string, Nodo>): string[] {
  const revisados = new Set<string>();
  const errores: string[] = [];
  for (const inicio of enOrden(nodos)) {
    const camino: string[] = [];
    let actual: string | null = inicio;
    while (actual !== null && !revisados.has(actual) && !camino.includes(actual)) {
      camino.push(actual);
      actual = nodos.get(actual)?.padre ?? null;
    }
    if (actual !== null && camino.includes(actual)) {
      const vuelta = [...camino.slice(camino.indexOf(actual)), actual];
      errores.push(`Hay un ciclo: ${vuelta.map((codigo) => nodos.get(codigo)?.codigo).join(" → ")} (RN-02).`);
    }
    camino.forEach((codigo) => revisados.add(codigo));
  }
  return errores;
}

/** Nivel de cada centro en el árbol final: la raíz es el 1. Solo vale si no hay ciclos. */
function niveles(nodos: ReadonlyMap<string, Nodo>): Map<string, number> {
  const nivel = new Map<string, number>();
  const calcular = (codigo: string): number => {
    const sabido = nivel.get(codigo);
    if (sabido !== undefined) {
      return sabido;
    }
    const padre = nodos.get(codigo)?.padre ?? null;
    const propio = padre === null ? 1 : calcular(padre) + 1;
    nivel.set(codigo, propio);
    return propio;
  };
  nodos.forEach((_, codigo) => calcular(codigo));
  return nivel;
}

function demasiadoHondos(nodos: ReadonlyMap<string, Nodo>, nivel: ReadonlyMap<string, number>): string[] {
  return enOrden(nodos).flatMap((codigo) => {
    const propio = nivel.get(codigo) ?? 0;
    const nodo = nodos.get(codigo);
    if (propio <= PROFUNDIDAD_MAXIMA || !nodo) {
      return [];
    }
    const quien = nodo.fila ? `Línea ${nodo.fila.linea}: ${nodo.codigo}` : `${nodo.codigo}, que no viene en el archivo,`;
    return [`${quien} quedaría en el nivel ${propio} y el máximo es ${PROFUNDIDAD_MAXIMA} (RN-02).`];
  });
}

function paso(fila: FilaCentro, existente: CentroExistente | undefined, nodos: ReadonlyMap<string, Nodo>): Paso | null {
  const padre = fila.padre === null ? null : (nodos.get(clave(fila.padre))?.codigo ?? fila.padre);
  if (!existente) {
    return { tipo: "crear", linea: fila.linea, codigo: fila.codigo, nombre: fila.nombre, padre };
  }
  const nombre = fila.nombre === existente.nombre ? null : { antes: existente.nombre, despues: fila.nombre };
  const mueve = claveOpcional(padre) !== claveOpcional(existente.padre);
  if (!nombre && !mueve) {
    return null;
  }
  return { tipo: "cambiar", linea: fila.linea, id: existente.id, codigo: existente.codigo, nombre, padre: mueve ? { antes: existente.padre, despues: padre } : null };
}

/**
 * Compara el archivo con los centros de la empresa (RN-02): crea lo nuevo, renombra y mueve lo que
 * cambia y deja como está lo que no viene. Valida el árbol que quedaría entero, con lo que no viene.
 */
export function planificar(filas: readonly FilaCentro[], existentes: readonly CentroExistente[]): ResultadoPlan {
  const porCodigo = new Map(existentes.map((centro) => [clave(centro.codigo), centro]));
  const nodos = arbolFinal(filas, porCodigo);
  const errores = [...repetidos(filas), ...padresInvalidos(filas, nodos)];
  const conCiclos = errores.length > 0 ? [] : ciclos(nodos);
  const nivel = errores.length > 0 || conCiclos.length > 0 ? new Map<string, number>() : niveles(nodos);
  const todos = [...errores, ...conCiclos, ...demasiadoHondos(nodos, nivel)];
  if (todos.length > 0) {
    return { ok: false, errores: todos };
  }
  const pasos = filas.map((fila) => paso(fila, porCodigo.get(clave(fila.codigo)), nodos)).filter((p): p is Paso => p !== null);
  const enviados = new Set(filas.map((fila) => clave(fila.codigo)));
  return {
    ok: true,
    plan: {
      pasos: pasos.toSorted((a, b) => (nivel.get(clave(a.codigo)) ?? 0) - (nivel.get(clave(b.codigo)) ?? 0)),
      sinCambios: filas.length - pasos.length,
      ausentes: existentes.filter((centro) => !enviados.has(clave(centro.codigo))),
    },
  };
}
