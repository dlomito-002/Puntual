import type { Catalogo, ClaseCatalogo } from "@carrousel/db/catalogo";

type Definiciones = Readonly<Record<string, string>>;

const ETIQUETAS: Readonly<Record<ClaseCatalogo, readonly [una: string, varias: string]>> = {
  servidor: ["la versión de", "versiones"],
  extensiones: ["la extensión", "extensiones"],
  tablas: ["la tabla", "tablas"],
  columnas: ["la columna", "columnas"],
  restricciones: ["la restricción", "restricciones"],
  indices: ["el índice", "índices"],
  politicas: ["la política", "políticas"],
  disparadores: ["el trigger", "triggers"],
  reglas: ["la regla", "reglas"],
  funciones: ["la función", "funciones"],
  vistas: ["la vista", "vistas"],
  otros: ["el objeto", "objetos"],
  permisos: ["el permiso", "permisos"],
};
const CLASES = Object.keys(ETIQUETAS) as readonly ClaseCatalogo[];
/** Más que esto es que faltan migraciones: la lista entera no diría más. */
const FALTAN_MAXIMO = 10;
/** Detrás va la huella, que no le dice nada a quien lo lee (ver `leerCatalogo`). */
const ANTES_DE_LA_HUELLA = " · ";

const legible = (definicion: string): string => (definicion.split(ANTES_DE_LA_HUELLA)[0] ?? "").replaceAll(/\s+/g, " ");

function distinta(cosa: string, esperada: string, actual: string): string {
  const [antes, ahora] = [legible(esperada), legible(actual)];
  return antes === ahora
    ? `No coincide ${cosa}: su contenido es otro.`
    : `No coincide ${cosa}: se esperaba «${antes}» y hay «${ahora}».`;
}

function compararClase(clase: ClaseCatalogo, esperado: Definiciones, actual: Definiciones, variantes: Definiciones): string[] {
  const [una, varias] = ETIQUETAS[clase];
  const [antes, ahora] = [new Map(Object.entries(esperado)), new Map(Object.entries(actual))];
  const faltan = [...antes.keys()].filter((nombre) => !ahora.has(nombre));
  const distintas = [...antes].flatMap(([nombre, definicion]) => {
    const hay = ahora.get(nombre);
    return hay === undefined || hay === definicion || hay === variantes[nombre] ? [] : [distinta(`${una} ${nombre}`, definicion, hay)];
  });
  // Las extensiones de más las trae puestas la imagen del servidor.
  const sobran = clase === "extensiones" ? [] : [...ahora.keys()].filter((nombre) => !antes.has(nombre));
  return [
    ...(faltan.length > FALTAN_MAXIMO
      ? [`Faltan ${faltan.length} ${varias}, por ejemplo ${faltan[0]}.`]
      : faltan.map((nombre) => `Falta ${una} ${nombre}.`)),
    ...distintas,
    ...sobran.map((nombre) => `Sobra ${una} ${nombre}.`),
  ];
}

/**
 * En qué se diferencia el esquema del que dejan las migraciones. Vacío: en nada.
 * `variantes`: otras definiciones que también valen (ver `VARIANTES_RESTAURADAS`).
 */
export const compararCatalogos = (esperado: Catalogo, actual: Catalogo, variantes: Partial<Catalogo> = {}): string[] =>
  CLASES.flatMap((clase) => compararClase(clase, esperado[clase], actual[clase], variantes[clase] ?? {}));
