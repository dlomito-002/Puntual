import { TOLERANCIA_POR_DEFECTO_MIN, type Turno } from "@carrousel/esquemas";

/** Un turno a medio escribir: lo que hay en los campos, que son texto. */
export interface Borrador {
  entrada: string;
  salida: string;
  toleranciaEntrada: string;
  toleranciaSalida: string;
}

const VACIO: Borrador = {
  entrada: "",
  salida: "",
  toleranciaEntrada: String(TOLERANCIA_POR_DEFECTO_MIN),
  toleranciaSalida: String(TOLERANCIA_POR_DEFECTO_MIN),
};

export const aBorrador = ({ entrada, salida, toleranciaEntrada, toleranciaSalida }: Turno): Borrador => ({
  entrada,
  salida,
  toleranciaEntrada: String(toleranciaEntrada),
  toleranciaSalida: String(toleranciaSalida),
});

export const aTurno = (dia: number, { entrada, salida, toleranciaEntrada, toleranciaSalida }: Borrador): Turno => ({
  dia,
  entrada,
  salida,
  toleranciaEntrada: Number(toleranciaEntrada),
  toleranciaSalida: Number(toleranciaSalida),
});

/** Casi siempre se repite el turno: un día nuevo empieza con el del día anterior que tenga. */
export const turnoPropuesto = (semana: readonly { dia: number; borrador: Borrador | null }[], dia: number): Borrador =>
  semana.findLast((otro) => otro.dia < dia && otro.borrador)?.borrador ?? VACIO;
