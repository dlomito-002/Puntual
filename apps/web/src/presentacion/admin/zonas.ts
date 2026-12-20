interface Zona {
  valor: string;
  texto: string;
}

export interface Region {
  nombre: string;
  zonas: readonly Zona[];
}

const REGIONES: Partial<Record<string, string>> = {
  Africa: "África",
  America: "América",
  Antarctica: "Antártida",
  Arctic: "Ártico",
  Asia: "Asia",
  Atlantic: "Atlántico",
  Australia: "Australia",
  Europe: "Europa",
  Indian: "Índico",
  Pacific: "Pacífico",
};
const SIN_REGION = "Otras";

const alfabetico = (a: string, b: string): number => a.localeCompare(b, "es");

/** «America/Argentina/Rio_Gallegos» es «Argentina / Rio Gallegos», de «América». */
function leer(valor: string): Zona & { region: string } {
  const [inicio = "", ...resto] = valor.replaceAll("_", " ").split("/");
  const region = REGIONES[inicio];
  return region ? { valor, region, texto: resto.join(" / ") } : { valor, region: SIN_REGION, texto: valor };
}

/**
 * C7: las zonas horarias que conoce este dispositivo. La guardada va siempre,
 * porque él puede llamarla de otra forma (Asia/Kolkata y Asia/Calcutta son la misma).
 */
export function zonasPorRegion(guardada: string): readonly Region[] {
  const zonas = [...new Set([...Intl.supportedValuesOf("timeZone"), guardada])].map(leer);
  return [...new Set(zonas.map(({ region }) => region))].map((nombre) => ({
    nombre,
    zonas: zonas
      .filter(({ region }) => region === nombre)
      .map(({ valor, texto }) => ({ valor, texto }))
      .sort((a, b) => alfabetico(a.texto, b.texto)),
  }));
}
