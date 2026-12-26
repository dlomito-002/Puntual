import { parseArgs } from "node:util";
import { migrar } from "@carrousel/db";
import pg from "pg";
import {
  conectar,
  destino,
  DIRECCION_INVALIDA,
  type Entorno,
  type Escribir,
  lanzarSiEsElPrincipal,
  mensaje,
  SALIDA_BIEN,
  SALIDA_FALLO,
  SALIDA_USO,
  sinSeparador,
} from "../comun/terminal.js";
import { BASE_DE_DESARROLLO, CLAVE_DEMO, CODIGO_DEMO, PERSONAS } from "./datos.js";
import { sembrar } from "./sembrar.js";

const USO = [
  "Uso: pnpm db:demo",
  "",
  `Prepara la base de desarrollo para probar la app: aplica las migraciones pendientes y crea el usuario de la API y una empresa de ejemplo (${CODIGO_DEMO}).`,
  "Si la empresa ya existe no la cambia. Solo funciona con una base de datos de esta máquina.",
  "DATABASE_URL (opcional): por defecto, la de deploy/docker-compose.dev.yml.",
];

const SERVIDORES_LOCALES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Se mira a dónde se conectaría `pg`, no la dirección escrita: `?host=` cambia el servidor. */
const esDeEstaMaquina = (direccion: string): boolean => SERVIDORES_LOCALES.has(new pg.Client({ connectionString: direccion }).host);

function leerOpciones(argumentos: readonly string[]): { readonly ayuda: boolean } | null {
  try {
    const { values } = parseArgs({ args: sinSeparador(argumentos), options: { ayuda: { type: "boolean", short: "h" } } });
    return { ayuda: values.ayuda ?? false };
  } catch {
    return null;
  }
}

const comoEntrar = (): string[] => [
  `Código de empresa: ${CODIGO_DEMO}`,
  `Contraseña de las tres cuentas: ${CLAVE_DEMO}`,
  ...PERSONAS.map(({ email, nombre, rol }) => `  ${email}: ${nombre} (${rol})`),
];

/** El comando `db:demo`. Devuelve el código de salida. */
export async function ejecutar(argumentos: readonly string[], entorno: Entorno, escribir: Escribir): Promise<number> {
  const opciones = leerOpciones(argumentos);
  if (opciones === null || opciones.ayuda) {
    USO.forEach(escribir);
    return opciones === null ? SALIDA_USO : SALIDA_BIEN;
  }
  const direccion = entorno.DATABASE_URL || BASE_DE_DESARROLLO;
  const base = destino(direccion);
  if (base === null) {
    escribir(DIRECCION_INVALIDA);
    return SALIDA_USO;
  }
  if (!esDeEstaMaquina(direccion)) {
    escribir("db:demo solo funciona con una base de datos de esta máquina: sus contraseñas están publicadas en el repositorio.");
    return SALIDA_USO;
  }
  escribir(`Base de datos: ${base}`);
  const cliente = await conectar(direccion, escribir);
  if (!cliente) {
    return SALIDA_FALLO;
  }
  try {
    await migrar(direccion);
    const esNueva = await sembrar(cliente);
    escribir(esNueva ? "Empresa de ejemplo creada." : "La empresa de ejemplo ya existe: no se ha cambiado. Al crearla, los datos eran:");
    comoEntrar().forEach(escribir);
    return SALIDA_BIEN;
  } catch (error) {
    escribir(`No se pudo preparar la base de datos: ${mensaje(error)}. DATABASE_URL debe ser la del usuario de las migraciones.`);
    return SALIDA_FALLO;
  } finally {
    await cliente.end();
  }
}

await lanzarSiEsElPrincipal(import.meta.url, ejecutar);
