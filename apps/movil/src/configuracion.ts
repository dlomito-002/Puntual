import type { CapacitorConfig } from "@capacitor/cli";
import { ID_APP } from "@carrousel/esquemas";
import { z } from "zod";

/** Página de `paginas/` que se ve si no se llega al servidor. */
export const PAGINA_SIN_CONEXION = "sin-conexion.html";
/** El primero que entiende `light-dark()`, con el que la web define sus colores. Con uno anterior se ve esa misma página. */
const WEBVIEW_MINIMO = 123;

/** Va escrito dentro de un script (`paginas.ts`), y `URL` admite comillas en el nombre del servidor. */
const NOMBRE_SERVIDOR = /^[a-z0-9.-]+$/;

const EQUIPOS_LOCALES = new Set(["localhost", "127.0.0.1"]);

/** Un origen, sin ruta ni credenciales. Con http la web no daría la ubicación, salvo en la propia máquina. */
function esOrigenDeLaApp(valor: string): boolean {
  const url = URL.parse(valor);
  if (url?.origin !== valor || !NOMBRE_SERVIDOR.test(url.hostname)) {
    return false;
  }
  return url.protocol === "https:" || (url.protocol === "http:" && EQUIPOS_LOCALES.has(url.hostname));
}

const esquemaEntorno = z.object({
  URL_APP: z
    .string({ error: "falta la dirección de la web publicada" })
    .refine(esOrigenDeLaApp, "debe ser un origen https://host[:puerto], sin ruta ni barra final (http solo en local)"),
});

/**
 * La APK abre la web publicada en vez de llevarla dentro: cada despliegue llega
 * a los teléfonos sin reinstalar, y la cookie de sesión sigue siendo de primera
 * parte. Sin `allowNavigation`: cualquier otro sitio se abre en el navegador.
 */
export function configuracionCapacitor(entorno: Record<string, string | undefined>): {
  urlApp: string;
  configuracion: CapacitorConfig;
} {
  const resultado = esquemaEntorno.safeParse(entorno);
  if (!resultado.success) {
    throw new Error(`URL_APP: ${resultado.error.issues.map(({ message }) => message).join("; ")}`);
  }
  const { URL_APP: urlApp } = resultado.data;
  return {
    urlApp,
    configuracion: {
      appId: ID_APP,
      appName: "Carrousel",
      webDir: "web",
      server: { url: urlApp, errorPath: PAGINA_SIN_CONEXION },
      plugins: {
        // La web ya deja sitio a las barras del sistema (`viewport-fit=cover`): así no da un salto al abrirse.
        SystemBars: { initialViewportFitValueHint: "cover" },
        // Harían peticiones a cualquier sitio sin pasar por la política de contenido de la web.
        CapacitorHttp: { disabled: true },
        CapacitorCookies: { disabled: true },
      },
      // En la APK de pruebas, Capacitor escribe en el registro del teléfono todo lo que se le pasa: también el CSV entero.
      loggingBehavior: "none",
      android: { minWebViewVersion: WEBVIEW_MINIMO },
    },
  };
}
