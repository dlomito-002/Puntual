import type { Coordenadas } from "@carrousel/dominio";

/** Posición del GPS del dispositivo (RNF-13). Solo sale de aquí: la app no deja escribirla. */
export interface Posicion extends Coordenadas {
  precisionMetros: number;
}

/** Motivo por el que no hay posición. `message` se puede mostrar tal cual (RNF-18). */
export class ErrorUbicacion extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorUbicacion";
  }
}

const ESPERA_MAXIMA_MS = 20_000;

/** Por el `code` de GeolocationPositionError. */
const MENSAJES: Partial<Record<number, string>> = {
  1: "Carrousel no tiene permiso para ver tu ubicación. Actívalo en los ajustes del navegador o del teléfono y vuelve a intentarlo.",
  2: "El teléfono no encuentra tu ubicación. Comprueba que el GPS está encendido e inténtalo de nuevo.",
  3: "La ubicación está tardando demasiado. Sal a un sitio despejado e inténtalo de nuevo.",
};
const MENSAJE_SIN_GPS = "Este dispositivo no puede dar tu ubicación, así que no se puede marcar desde aquí.";

/** Pide el permiso en este momento, no antes (RNF-18). Nunca usa una posición guardada. */
export function obtenerPosicion(): Promise<Posicion> {
  // Sin HTTPS el navegador no ofrece la ubicación.
  if (!("geolocation" in navigator)) {
    return Promise.reject(new ErrorUbicacion(MENSAJE_SIN_GPS));
  }
  return new Promise((resolver, rechazar) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolver({ latitud: coords.latitude, longitud: coords.longitude, precisionMetros: coords.accuracy }),
      ({ code }) => rechazar(new ErrorUbicacion(MENSAJES[code] ?? MENSAJE_SIN_GPS)),
      { enableHighAccuracy: true, timeout: ESPERA_MAXIMA_MS, maximumAge: 0 },
    );
  });
}
