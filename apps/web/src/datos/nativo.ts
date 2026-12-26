/**
 * Lo que Capacitor añade a la página cuando se abre dentro de la APK (`apps/movil`).
 * La web se despliega sin reinstalar la APK: puede encontrarse con una más antigua,
 * así que nada de lo que se pida aquí puede ser imprescindible.
 */
interface PuenteNativo {
  nativePromise: (complemento: string, metodo: string, opciones: object) => Promise<unknown>;
  isPluginAvailable: (complemento: string) => boolean;
}

const puente = (): PuenteNativo | undefined => (globalThis as { Capacitor?: PuenteNativo }).Capacitor;

const ENLACES_NATIVOS = "Enlaces";

export const enLaApk = (): boolean => puente() !== undefined;

/** Una APK anterior a la 8b no sabe hacerlo. */
export const puedeAbrirNavegador = (): boolean => puente()?.isPluginAvailable(ENLACES_NATIVOS) === true;

/** Abre una dirección de la propia web en el navegador del teléfono, encima de la app. */
export async function abrirEnNavegador(url: string): Promise<void> {
  await puente()?.nativePromise(ENLACES_NATIVOS, "abrirEnNavegador", { url });
}

/** Un WebView no descarga archivos: Android pregunta dónde guardarlo. Cancelar no es un error. */
export async function guardarCsvEnElTelefono(nombre: string, contenido: string): Promise<void> {
  await puente()?.nativePromise("Archivos", "guardarCsv", { nombre, contenido });
}

/** Color de la hora y la batería. El nombre es el del fondo: DARK las pinta claras. */
const ESTILO_BARRAS = { automatico: "DEFAULT", claro: "LIGHT", oscuro: "DARK" } as const;

/** Las barras del teléfono siguen el tema elegido en la app, que puede no ser el del sistema. */
export function pintarBarras(tema: keyof typeof ESTILO_BARRAS): void {
  const pedir = (complemento: string, metodo: string, opciones: object): void => {
    // Si falla solo se leen peor: no hay nada que la persona pueda hacer.
    puente()?.nativePromise(complemento, metodo, opciones).catch(() => undefined);
  };
  pedir("SystemBars", "setStyle", { style: ESTILO_BARRAS[tema] });
  pedir("Fondo", "fijar", { tema });
}
