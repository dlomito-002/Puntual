/** Las órdenes que entiende la consola de pruebas, leídas de una línea. Sin I/O. */

export const METODOS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type Metodo = (typeof METODOS)[number];

export type Orden =
  | { readonly tipo: "entrar"; readonly alias: string; readonly correo: string }
  | { readonly tipo: "peticion"; readonly alias: string | null; readonly metodo: Metodo; readonly ruta: string; readonly cuerpo: unknown }
  | { readonly tipo: "salir"; readonly alias: string }
  | { readonly tipo: "quienes" }
  | { readonly tipo: "ayuda" }
  | { readonly tipo: "fin" }
  | { readonly tipo: "nada" }
  | { readonly tipo: "error"; readonly mensaje: string };

const USO_ENTRAR = "Escribe «entrar <nombre> <correo>», por ejemplo «entrar ana ana@empresa.com».";
const USO_PETICION = "Escribe «como <nombre> <MÉTODO> <ruta> [cuerpo JSON]», por ejemplo «como ana GET /yo».";
const USO_SALIR = "Escribe «salir <nombre>».";
const ALIAS = /^[a-z0-9_-]{1,20}$/;

const error = (mensaje: string): Orden => ({ tipo: "error", mensaje });

function leerAlias(texto: string): string | Orden {
  const alias = texto.toLowerCase();
  return ALIAS.test(alias) ? alias : error(`«${texto}» no vale como nombre: usa letras, números, «-» o «_» (hasta 20).`);
}

/** Separa la primera palabra del resto, que se conserva tal cual (puede ser un JSON con espacios). */
function primera(texto: string): readonly [palabra: string, resto: string] {
  const [palabra = "", resto = ""] = texto.trim().split(/\s+([\s\S]*)/);
  return [palabra, resto];
}

const esMetodo = (texto: string): texto is Metodo => (METODOS as readonly string[]).includes(texto);

function leerCuerpo(metodo: Metodo, texto: string): { readonly cuerpo: unknown } | Orden {
  if (texto === "") {
    return { cuerpo: undefined };
  }
  if (metodo === "GET") {
    return error("Una petición GET no lleva cuerpo.");
  }
  try {
    return { cuerpo: JSON.parse(texto) as unknown };
  } catch (fallo) {
    return error(`El cuerpo no es JSON válido: ${fallo instanceof Error ? fallo.message : String(fallo)}`);
  }
}

function leerPeticion(alias: string | null, texto: string): Orden {
  const [metodoEscrito, despues] = primera(texto);
  const [ruta, cuerpoEscrito] = primera(despues);
  if (metodoEscrito === "" || ruta === "") {
    return error(USO_PETICION);
  }
  const metodo = metodoEscrito.toUpperCase();
  if (!esMetodo(metodo)) {
    return error(`No entiendo «${metodoEscrito}»: el método es ${METODOS.join(", ")}.`);
  }
  // Que no se salga de la API, o que no sea el inicio de sesión, se comprueba con la dirección resuelta (api.ts).
  if (!ruta.startsWith("/")) {
    return error("La ruta empieza por /, por ejemplo /yo.");
  }
  const cuerpo = leerCuerpo(metodo, cuerpoEscrito.trim());
  return "tipo" in cuerpo ? cuerpo : { tipo: "peticion", alias, metodo, ruta, cuerpo: cuerpo.cuerpo };
}

function leerEntrar(argumentos: readonly string[]): Orden {
  const [nombre, correo, ...sobra] = argumentos;
  if (sobra.length > 0) {
    return error("La contraseña no se escribe en la orden: te la pido después, sin que se vea.");
  }
  if (nombre === undefined || correo === undefined) {
    return error(USO_ENTRAR);
  }
  const alias = leerAlias(nombre);
  if (typeof alias !== "string") {
    return alias;
  }
  return correo.includes("@") ? { tipo: "entrar", alias, correo } : error(`«${correo}» no es un correo. ${USO_ENTRAR}`);
}

function leerSalir(argumentos: readonly string[]): Orden {
  const [nombre, ...sobra] = argumentos;
  if (nombre === undefined || sobra.length > 0) {
    return error(USO_SALIR);
  }
  const alias = leerAlias(nombre);
  return typeof alias === "string" ? { tipo: "salir", alias } : alias;
}

function leerComo(resto: string): Orden {
  const [nombre, peticion] = primera(resto);
  if (nombre === "") {
    return error(USO_PETICION);
  }
  const alias = leerAlias(nombre);
  return typeof alias === "string" ? leerPeticion(alias, peticion) : alias;
}

export function leerOrden(linea: string): Orden {
  const [palabra, resto] = primera(linea);
  const argumentos = resto === "" ? [] : resto.trim().split(/\s+/);
  switch (palabra.toLowerCase()) {
    case "":
      return { tipo: "nada" };
    case "ayuda":
    case "?":
      return { tipo: "ayuda" };
    case "quienes":
    case "quiénes":
      return { tipo: "quienes" };
    case "fin":
      return { tipo: "fin" };
    case "entrar":
      return leerEntrar(argumentos);
    case "salir":
      return leerSalir(argumentos);
    case "como":
      return leerComo(resto);
    default:
      return esMetodo(palabra.toUpperCase())
        ? leerPeticion(null, linea)
        : error(`No entiendo «${palabra}». Escribe «ayuda» para ver las órdenes.`);
  }
}
