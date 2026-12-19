import { type Aviso, esquemaAviso } from "@carrousel/esquemas";
import { RUTA_API } from "./cliente.js";

/** El servidor da señales cada 25 s: con este silencio, el canal está muerto aunque el navegador no lo sepa. */
const SILENCIO_MAXIMO_MS = 60_000;
/** Espera antes de insistir si el servidor rechaza el canal; se duplica cada vez. */
const PRIMERA_ESPERA_MS = 5_000;
const ESPERA_MAXIMA_MS = 60_000;

/** Pudieron perderse avisos: hay que volver a mirar todo. */
const TODO: Aviso = { tema: "todo", propio: true };

/** Null si no se entiende: la API puede ir por delante de la app. */
function leer(texto: string): Aviso | null {
  try {
    return esquemaAviso.safeParse(JSON.parse(texto)).data ?? null;
  } catch {
    return null;
  }
}

/**
 * Escucha los avisos del servidor (RNF-14) mientras la app está a la vista: en
 * segundo plano gastaría batería. Cada vez que el canal se abre avisa de «todo».
 * Devuelve cómo dejar de escuchar.
 */
export function escucharAvisos(alAvisar: (aviso: Aviso) => void): () => void {
  let canal: EventSource | null = null;
  let vigilancia: ReturnType<typeof setTimeout> | undefined;
  let reintento: ReturnType<typeof setTimeout> | undefined;
  let espera = PRIMERA_ESPERA_MS;

  const cerrar = (): void => {
    clearTimeout(vigilancia);
    clearTimeout(reintento);
    canal?.close();
    canal = null;
  };
  const vigilar = (): void => {
    clearTimeout(vigilancia);
    vigilancia = setTimeout(abrir, SILENCIO_MAXIMO_MS);
  };
  const abrir = (): void => {
    cerrar();
    const nuevo = new EventSource(`${RUTA_API}/avisos`);
    canal = nuevo;
    vigilar();
    nuevo.onopen = () => {
      espera = PRIMERA_ESPERA_MS;
      vigilar();
      // También la primera vez: entre cargar la pantalla y abrir el canal pudo cambiar algo.
      alAvisar(TODO);
    };
    nuevo.addEventListener("pulso", vigilar);
    nuevo.onmessage = ({ data }) => {
      vigilar();
      const aviso = leer(String(data));
      if (aviso) {
        alAvisar(aviso);
      }
    };
    nuevo.onerror = () => {
      // Con un corte de red el navegador vuelve a conectar solo; si el servidor lo rechaza, desiste.
      if (nuevo.readyState !== EventSource.CLOSED) {
        return;
      }
      cerrar();
      reintento = setTimeout(abrir, espera);
      espera = Math.min(espera * 2, ESPERA_MAXIMA_MS);
      // Sin canal, al menos se refresca en cada intento; y si la sesión ya no vale, se descubre aquí.
      alAvisar(TODO);
    };
  };
  const segunVisibilidad = (): void => {
    if (document.hidden) {
      cerrar();
    } else if (!canal) {
      abrir();
    }
  };

  document.addEventListener("visibilitychange", segunVisibilidad);
  segunVisibilidad();
  return () => {
    document.removeEventListener("visibilitychange", segunVisibilidad);
    cerrar();
  };
}
