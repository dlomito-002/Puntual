/**
 * Lo que Capacitor añade a la página cuando se abre dentro de la APK (`apps/movil`).
 * La web se despliega sin reinstalar la APK: puede encontrarse con una más antigua,
 * así que nada de lo que se pida aquí puede ser imprescindible.
 */
interface PuenteNativo {
  nativePromise: (complemento: string, metodo: string, opciones: object) => Promise<unknown>;
}

const puente = (): PuenteNativo | undefined => (globalThis as { Capacitor?: PuenteNativo }).Capacitor;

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
