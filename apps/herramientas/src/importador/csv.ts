import { CsvError, parse } from "csv-parse/sync";

/** Un centro tal como viene en el archivo. `padre` es el código del padre; sin él, es una raíz. */
export interface FilaCentro {
  readonly linea: number;
  readonly codigo: string;
  readonly nombre: string;
  readonly padre: string | null;
}

export type LecturaCsv = { readonly ok: true; readonly filas: readonly FilaCentro[] } | { readonly ok: false; readonly errores: readonly string[] };

const COLUMNAS = ["codigo", "nombre", "padre"] as const;
type Columna = (typeof COLUMNAS)[number];
const FORMATO = `La primera línea debe ser: ${COLUMNAS.join(",")}`;
/** Como en la API (`textoDeUnaLinea`): ni saltos de línea ni otros caracteres de control. */
const DE_UNA_LINEA = /^\P{Cc}*$/u;

/** Un registro del CSV y la línea en la que empieza. */
interface Registro {
  readonly campos: readonly string[];
  readonly linea: number;
}

/** Como lo cuenta un editor: un CRLF es un solo salto. */
const SALTO = /\r\n|\r|\n/g;

const fallo = (...errores: string[]): LecturaCsv => ({ ok: false, errores });

/** «Código» y «CODIGO» son la columna `codigo`. */
const normalizar = (nombre: string): string =>
  nombre
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase();

/**
 * Las líneas se cuentan aquí, con el texto de cada registro, y no con `info.lines`: csv-parse cuenta
 * dos líneas por cada CRLF entre comillas, y desplazaría el número de todas las siguientes.
 * Las líneas vacías también pasan por aquí, para no perder la cuenta; se descartan después.
 */
function leerRegistros(texto: string): readonly Registro[] | string {
  let saltos = 0;
  const conLinea = ({ record, raw }: { record: string[]; raw: string }): Registro => {
    const linea = 1 + saltos;
    saltos += raw.match(SALTO)?.length ?? 0;
    return { campos: record, linea };
  };
  try {
    // Con `raw`, `on_record` recibe { record, raw }, y cada registro es lo que devuelve: los tipos
    // de csv-parse no contemplan ninguna de las dos cosas.
    const registros = parse(texto, {
      bom: true,
      raw: true,
      relax_column_count: true,
      on_record: conLinea as unknown as (record: string[]) => string[],
    }) as unknown as Registro[];
    return registros.filter(({ campos }) => campos.some((campo) => campo.trim() !== ""));
  } catch (error) {
    if (error instanceof CsvError) {
      return `Línea ${1 + saltos}: hay unas comillas sin cerrar o mal puestas.`;
    }
    throw error;
  }
}

/** Qué posición ocupa cada columna, o por qué la cabecera no vale. */
function leerCabecera(cabecera: readonly string[]): Record<Columna, number> | string {
  const nombres = cabecera.map(normalizar);
  const repetida = nombres.find((nombre, i) => nombres.indexOf(nombre) !== i);
  if (repetida !== undefined) {
    return `Columna repetida: ${repetida}. ${FORMATO}`;
  }
  const faltan = COLUMNAS.filter((columna) => !nombres.includes(columna));
  if (faltan.length > 0) {
    return `Faltan columnas: ${faltan.join(", ")}. ${FORMATO}`;
  }
  const sobran = nombres.filter((nombre) => !(COLUMNAS as readonly string[]).includes(nombre));
  if (sobran.length > 0) {
    return `Columnas que no se reconocen: ${sobran.map((nombre) => nombre || "(sin nombre)").join(", ")}. ${FORMATO}`;
  }
  return { codigo: nombres.indexOf("codigo"), nombre: nombres.indexOf("nombre"), padre: nombres.indexOf("padre") };
}

function leerFila({ campos, linea }: Registro, posiciones: Record<Columna, number>): FilaCentro | string {
  if (campos.length !== COLUMNAS.length) {
    return `Línea ${linea}: tiene ${campos.length} campos y deben ser ${COLUMNAS.length}.`;
  }
  const [codigo, nombre, padre] = COLUMNAS.map((columna) => (campos[posiciones[columna]] ?? "").trim());
  const conControl = COLUMNAS.find((columna) => !DE_UNA_LINEA.test(campos[posiciones[columna]] ?? ""));
  if (conControl !== undefined) {
    return `Línea ${linea}: el ${conControl === "codigo" ? "código" : conControl} no puede llevar saltos de línea ni caracteres de control.`;
  }
  if (!codigo) {
    return `Línea ${linea}: falta el código.`;
  }
  if (!nombre) {
    return `Línea ${linea}: falta el nombre.`;
  }
  return { linea, codigo, nombre, padre: padre || null };
}

/**
 * Lee el CSV de centros de costo: separado por comas, en UTF-8 (con o sin BOM) y con la cabecera
 * `codigo,nombre,padre` en cualquier orden. Reúne los errores de todas las líneas antes de parar.
 */
export function leerCsvCentros(texto: string): LecturaCsv {
  if (texto.replace(/^\uFEFF/, "").trim() === "") {
    return fallo("El archivo está vacío.");
  }
  const registros = leerRegistros(texto);
  if (typeof registros === "string") {
    return fallo(registros);
  }
  const [cabecera, ...resto] = registros;
  const posiciones = leerCabecera(cabecera?.campos ?? []);
  if (typeof posiciones === "string") {
    return fallo(posiciones);
  }
  if (resto.length === 0) {
    return fallo("El archivo no trae ningún centro.");
  }
  const leidas = resto.map((registro) => leerFila(registro, posiciones));
  const errores = leidas.filter((leida): leida is string => typeof leida === "string");
  return errores.length > 0 ? fallo(...errores) : { ok: true, filas: leidas.filter((leida): leida is FilaCentro => typeof leida !== "string") };
}
