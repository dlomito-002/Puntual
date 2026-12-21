import { leerCoordenadas } from "@carrousel/dominio";
import { useMutation } from "@tanstack/react-query";
import type { ClipboardEvent } from "react";
import { obtenerPosicion } from "../../datos/ubicacion.js";
import { Aviso, AvisoError } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { distancia } from "../formato.js";
import { Croquis } from "../jornadas/Croquis.js";
import {
  type BorradorParque,
  type CoordenadasEscritas,
  coordenadasEscritas,
  coordenadasRedondeadas,
  geocercaDe,
  LATITUD_MAXIMA,
  LONGITUD_MAXIMA,
} from "./borrador-parque.js";

/** Con peor precisión, la posición puede quedar lejos de donde está la persona. */
const PRECISION_SUFICIENTE_M = 50;

interface Propiedades {
  borrador: BorradorParque;
  alCambiar: (cambios: Partial<CoordenadasEscritas>) => void;
}

/**
 * C6: la ubicación se escribe, se pega como la copia un mapa o se toma del GPS,
 * y se comprueba en un croquis. Sin mapas de terceros: recibirían la ubicación.
 * Sin `inputMode="decimal"`: en iOS ese teclado no tiene signo menos.
 */
export function UbicacionParque({ borrador, alCambiar }: Propiedades) {
  // Un campo numérico descarta «14.6, -90.5» (su valor queda vacío): se mira lo pegado antes de que llegue a él.
  const pegar = (evento: ClipboardEvent<HTMLInputElement>): void => {
    const pegadas = leerCoordenadas(evento.clipboardData.getData("text/plain"));
    if (pegadas) {
      evento.preventDefault();
      alCambiar(coordenadasEscritas(pegadas));
    }
  };
  return (
    <>
      <Campo
        etiqueta="Latitud"
        ayuda="Puedes pegar las dos coordenadas juntas, como las copia Google Maps."
        type="number"
        step="any"
        min={-LATITUD_MAXIMA}
        max={LATITUD_MAXIMA}
        valor={borrador.latitud}
        alCambiar={(latitud) => alCambiar({ latitud })}
        onPaste={pegar}
      />
      <Campo
        etiqueta="Longitud"
        type="number"
        step="any"
        min={-LONGITUD_MAXIMA}
        max={LONGITUD_MAXIMA}
        valor={borrador.longitud}
        alCambiar={(longitud) => alCambiar({ longitud })}
        onPaste={pegar}
      />
      <PosicionActual borrador={borrador} alCambiar={alCambiar} />
    </>
  );
}

/** Pide la posición al tocar el botón, nunca antes, y sin usar una guardada. */
function PosicionActual({ borrador, alCambiar }: Propiedades) {
  const gps = useMutation({ mutationFn: obtenerPosicion });
  const geocerca = geocercaDe(borrador);
  const posicion = gps.data;
  const ubicar = (): void => gps.mutate(undefined, { onSuccess: (nueva) => alCambiar(coordenadasRedondeadas(nueva)) });
  return (
    <>
      <button type="button" className="boton boton-secundario" disabled={gps.isPending} onClick={ubicar}>
        {gps.isPending ? "Buscando tu ubicación…" : "Usar mi ubicación actual"}
      </button>
      <AvisoError error={gps.error} />
      {posicion && posicion.precisionMetros > PRECISION_SUFICIENTE_M && (
        <Aviso tipo="info">
          El GPS tiene una precisión de ±{distancia(posicion.precisionMetros)}: la ubicación puede no ser exacta. Prueba
          en un sitio despejado.
        </Aviso>
      )}
      {/* Sigue al formulario: sirve para comprobar la geocerca escrita. */}
      {posicion && geocerca && (
        <Croquis parque={{ ...geocerca, nombre: borrador.nombre.trim() || "este parque" }} posicion={posicion} />
      )}
    </>
  );
}
