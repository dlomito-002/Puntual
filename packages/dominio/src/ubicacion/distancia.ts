export interface Coordenadas {
  latitud: number;
  longitud: number;
}

/** El mismo radio medio que usa PostGIS en ST_DistanceSphere. */
const RADIO_TIERRA_METROS = 6_371_008.7714;

const aRadianes = (grados: number): number => (grados * Math.PI) / 180;

/** Diferencia de longitud por el lado corto, entre -180 y 180. */
const diferenciaLongitud = (desde: number, hasta: number): number => ((hasta - desde + 540) % 360) - 180;

/** Distancia sobre la esfera (haversine). Orienta a la persona; quien decide si está dentro es el servidor (RN-13). */
export function distanciaMetros(a: Coordenadas, b: Coordenadas): number {
  const mitadLatitud = Math.sin(aRadianes(b.latitud - a.latitud) / 2);
  const mitadLongitud = Math.sin(aRadianes(diferenciaLongitud(a.longitud, b.longitud)) / 2);
  const h = mitadLatitud ** 2 + Math.cos(aRadianes(a.latitud)) * Math.cos(aRadianes(b.latitud)) * mitadLongitud ** 2;
  return 2 * RADIO_TIERRA_METROS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Metros hacia el este y el norte desde `centro`. Aproximación plana: vale para dibujar distancias cortas. */
export function desplazamientoMetros(centro: Coordenadas, punto: Coordenadas): { este: number; norte: number } {
  return {
    este:
      RADIO_TIERRA_METROS *
      aRadianes(diferenciaLongitud(centro.longitud, punto.longitud)) *
      Math.cos(aRadianes(centro.latitud)),
    norte: RADIO_TIERRA_METROS * aRadianes(punto.latitud - centro.latitud),
  };
}
