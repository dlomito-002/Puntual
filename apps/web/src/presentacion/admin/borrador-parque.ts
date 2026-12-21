import type { Coordenadas } from "@carrousel/dominio";
import { type ParqueDeLaEmpresa, RADIO_MAXIMO_M, RADIO_MINIMO_M, RADIO_POR_DEFECTO_M } from "@carrousel/esquemas";
import type { CambiosParque, DatosParque } from "../../datos/parques.js";
import type { Geocerca } from "../jornadas/Croquis.js";

/** Un parque a medio escribir: lo que hay en los campos, que son texto. */
export interface BorradorParque {
  codigo: string;
  nombre: string;
  direccion: string;
  latitud: string;
  longitud: string;
  radioMetros: string;
  centroCostoId: string;
}

export type CoordenadasEscritas = Pick<BorradorParque, "latitud" | "longitud">;

/** Unos 11 cm: más de lo que afina cualquier GPS. */
const DECIMALES_COORDENADAS = 6;
export const LATITUD_MAXIMA = 90;
export const LONGITUD_MAXIMA = 180;

export const PARQUE_VACIO: BorradorParque = {
  codigo: "",
  nombre: "",
  direccion: "",
  latitud: "",
  longitud: "",
  radioMetros: String(RADIO_POR_DEFECTO_M),
  centroCostoId: "",
};

export const aBorrador = (parque: ParqueDeLaEmpresa): BorradorParque => ({
  codigo: parque.codigo,
  nombre: parque.nombre,
  direccion: parque.direccion ?? "",
  latitud: String(parque.latitud),
  longitud: String(parque.longitud),
  radioMetros: String(parque.radioMetros),
  centroCostoId: parque.centros.find(({ principal }) => principal)?.id ?? "",
});

/** Lo escrito, como lo guardaría el servidor: los textos sin espacios en los extremos. */
const valores = (borrador: BorradorParque): Required<DatosParque> => ({
  codigo: borrador.codigo.trim(),
  nombre: borrador.nombre.trim(),
  direccion: borrador.direccion.trim(),
  latitud: Number(borrador.latitud),
  longitud: Number(borrador.longitud),
  radioMetros: Number(borrador.radioMetros),
  centroCostoId: borrador.centroCostoId,
});

/** Para crearlo. Sin dirección, no se envía. */
export function aDatos(borrador: BorradorParque): DatosParque {
  const { direccion, ...resto } = valores(borrador);
  return direccion === "" ? resto : { ...resto, direccion };
}

/** Solo lo que difiere de lo guardado: volver al valor original no cuenta. Una dirección vacía la borra. */
export function cambiosDe(guardado: ParqueDeLaEmpresa, borrador: BorradorParque): CambiosParque {
  const antes = valores(aBorrador(guardado));
  const ahora = valores(borrador);
  const campos = Object.keys(ahora) as (keyof DatosParque)[];
  return Object.fromEntries(campos.filter((campo) => ahora[campo] !== antes[campo]).map((campo) => [campo, ahora[campo]]));
}

/** La geocerca escrita, si se puede dibujar. */
export function geocercaDe(borrador: BorradorParque): Omit<Geocerca, "nombre"> | null {
  if ([borrador.latitud, borrador.longitud, borrador.radioMetros].some((texto) => texto.trim() === "")) {
    return null;
  }
  const { latitud, longitud, radioMetros } = valores(borrador);
  const valida =
    Math.abs(latitud) <= LATITUD_MAXIMA &&
    Math.abs(longitud) <= LONGITUD_MAXIMA &&
    radioMetros >= RADIO_MINIMO_M &&
    radioMetros <= RADIO_MAXIMO_M;
  return valida ? { latitud, longitud, radioMetros } : null;
}

export const coordenadasEscritas = ({ latitud, longitud }: Coordenadas): CoordenadasEscritas => ({
  latitud: String(latitud),
  longitud: String(longitud),
});

/** Las del GPS traen más decimales de los que tiene sentido guardar. */
export const coordenadasRedondeadas = ({ latitud, longitud }: Coordenadas): CoordenadasEscritas =>
  coordenadasEscritas({
    latitud: Number(latitud.toFixed(DECIMALES_COORDENADAS)),
    longitud: Number(longitud.toFixed(DECIMALES_COORDENADAS)),
  });
