import { desplazamientoMetros, distanciaMetros } from "@carrousel/dominio";
import type { Parque } from "@carrousel/esquemas";
import type { Posicion } from "../../datos/ubicacion.js";
import { distancia } from "../formato.js";

/** El dibujo va de -100 a 100, con el parque en el centro y el norte arriba. */
const MITAD = 100;
const MARGEN = 1.2;
const RADIO_MINIMO = 3;

/** Lo que hace falta para dibujar: también vale un parque a medio escribir (C6). */
export type Geocerca = Pick<Parque, "nombre" | "latitud" | "longitud" | "radioMetros">;

/**
 * Mapa informativo de B2: la geocerca y la posición, a escala. No se puede tocar
 * ni mover (RNF-13). Sin calles: un mapa de terceros recibiría la ubicación.
 */
export function Croquis({ parque, posicion }: { parque: Geocerca; posicion: Posicion }) {
  const { este, norte } = desplazamientoMetros(parque, posicion);
  const escala = MITAD / (Math.max(parque.radioMetros, Math.hypot(este, norte)) * MARGEN);
  const x = este * escala;
  const y = -norte * escala;
  const lejania = distancia(distanciaMetros(parque, posicion));
  return (
    <figure className="croquis">
      <svg viewBox="-100 -100 200 200" aria-hidden="true">
        <circle className="croquis-geocerca" r={Math.max(RADIO_MINIMO, parque.radioMetros * escala)} />
        <circle className="croquis-precision" cx={x} cy={y} r={posicion.precisionMetros * escala} />
        <circle className="croquis-persona" cx={x} cy={y} r="5" />
      </svg>
      <figcaption>
        Estás a {lejania} del centro de {parque.nombre}, que abarca {distancia(parque.radioMetros)} a la redonda. Precisión del
        GPS: ±{distancia(posicion.precisionMetros)}.
      </figcaption>
    </figure>
  );
}
