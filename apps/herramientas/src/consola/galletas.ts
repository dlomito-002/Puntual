/**
 * Las cookies de una identidad, solo en memoria. Hay un único servidor, así que no hace falta mirar
 * el dominio ni la ruta: basta con guardar las que pone y borrar las que caducan.
 */
export type Galletas = ReadonlyMap<string, string>;

export const GALLETAS_VACIAS: Galletas = new Map();

/** Como `nombreCookieSesion` en la API: con TLS lleva el prefijo `__Host-`. */
const SESION = new Set(["carrousel_sesion", "__Host-carrousel_sesion"]);

interface Cookie {
  readonly nombre: string;
  readonly valor: string;
  readonly caducada: boolean;
}

function caducada(atributos: readonly string[], ahora: number): boolean {
  return atributos.some((atributo) => {
    const [clave = "", valor = ""] = atributo.split(/=([\s\S]*)/);
    switch (clave.trim().toLowerCase()) {
      case "max-age":
        return Number(valor) <= 0;
      case "expires":
        return Date.parse(valor) <= ahora;
      default:
        return false;
    }
  });
}

function leerCookie(cabecera: string, ahora: number): Cookie | null {
  const [par = "", ...atributos] = cabecera.split(";");
  const igual = par.indexOf("=");
  const nombre = par.slice(0, igual).trim();
  if (igual < 0 || nombre === "") {
    return null;
  }
  return { nombre, valor: par.slice(igual + 1).trim(), caducada: caducada(atributos, ahora) };
}

/** Las de antes con las que trae una respuesta (`Headers.getSetCookie()`). No cambia las de antes. */
export function aplicarCookies(galletas: Galletas, cabeceras: readonly string[], ahora = Date.now()): Galletas {
  return cabeceras.reduce<Galletas>((actuales, cabecera) => {
    const cookie = leerCookie(cabecera, ahora);
    if (cookie === null) {
      return actuales;
    }
    const siguientes = new Map(actuales);
    if (cookie.caducada) {
      siguientes.delete(cookie.nombre);
    } else {
      siguientes.set(cookie.nombre, cookie.valor);
    }
    return siguientes;
  }, galletas);
}

export function cabeceraCookie(galletas: Galletas): string | undefined {
  return galletas.size === 0 ? undefined : [...galletas].map(([nombre, valor]) => `${nombre}=${valor}`).join("; ");
}

export const tieneSesion = (galletas: Galletas): boolean => [...galletas.keys()].some((nombre) => SESION.has(nombre));
