import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hash } from "@node-rs/argon2";
import { levantarBaseDePruebas } from "@carrousel/db/pruebas";
import pg from "pg";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { guardarEntorno, type Entorno } from "./entorno.js";
import { lanzar, puertoLibre, type Proceso } from "./procesos.js";

/** La misma que `deploy/docker-compose.dev.yml`. */
const IMAGEN_CORREO = "axllent/mailpit:v1.29";
const PUERTO_SMTP = 1025;
const PUERTO_WEB_CORREO = 8025;

const RAIZ_REPO = fileURLToPath(new URL("../../../", import.meta.url));
const DIRECTORIO_API = `${RAIZ_REPO}apps/api`;
const DIRECTORIO_WEB = `${RAIZ_REPO}apps/web`;
const VITE = "node_modules/vite/bin/vite.js";
/** Lo que escriben la API y la web en cada ejecución. El CI lo guarda si algo falla. */
const DIRECTORIO_REGISTROS = fileURLToPath(new URL("../registros/", import.meta.url));

const CODIGO_EMPRESA = "E2E-JARDINES";
/** En la Ciudad de Guatemala: la zona por defecto de una empresa es America/Guatemala. */
const PARQUE = { nombre: "Parque Central", latitud: 14.642_5, longitud: -90.513_3, radioMetros: 150 } as const;

type Detener = () => Promise<void>;

/** Lo que va arrancando, para pararlo en orden inverso aunque algo falle por el camino. */
function crearApagado() {
  let pendientes: readonly Detener[] = [];
  return {
    anotar: (detener: Detener): void => {
      pendientes = [...pendientes, detener];
    },
    /** Lo intenta con todo, aunque algo falle al pararse, y devuelve lo que falló. */
    detenerTodo: async (): Promise<readonly unknown[]> => {
      const errores: unknown[] = [];
      for (const detener of pendientes.toReversed()) {
        try {
          await detener();
        } catch (error) {
          errores.push(error);
        }
      }
      pendientes = [];
      return errores;
    },
  };
}

type Apagado = ReturnType<typeof crearApagado>;

/**
 * Levanta todo desde cero para cada ejecución: Postgres con las migraciones, un Mailpit,
 * la API y la web compilada detrás de su proxy, como en un despliegue. Devuelve cómo pararlo.
 */
export default async function preparar(): Promise<Detener> {
  if (!existsSync(`${DIRECTORIO_WEB}/dist/index.html`)) {
    throw new Error("Falta compilar la web: lanza las pruebas con «pnpm e2e», que la compila antes.");
  }
  const apagado = crearApagado();
  try {
    guardarEntorno(await levantarTodo(apagado));
  } catch (error) {
    // El error que cuenta es el de arrancar: lo que falle al pararse después no debe taparlo.
    await apagado.detenerTodo();
    throw error;
  }
  return async () => {
    const errores = await apagado.detenerTodo();
    if (errores.length > 0) {
      throw new AggregateError(errores, "No se pudo parar todo lo que levantaron las pruebas");
    }
  };
}

async function levantarTodo(apagado: Apagado): Promise<Entorno> {
  const { base, correo } = await levantarContenedores(apagado);
  const [puertoApi, puertoWeb] = await Promise.all([puertoLibre(), puertoLibre()]);
  const urlApi = `http://127.0.0.1:${puertoApi}`;
  const urlWeb = `http://127.0.0.1:${puertoWeb}`;
  // nodemailer busca el nombre por DNS, sin mirar /etc/hosts: «localhost» no lo encuentra.
  const host = correo.getHost() === "localhost" ? "127.0.0.1" : correo.getHost();
  const smtp = `smtp://${host}:${correo.getMappedPort(PUERTO_SMTP)}`;

  apagado.anotar((await lanzarApi({ urlBaseDatos: base.urlApp, puerto: puertoApi, urlWeb, smtp })).detener);
  apagado.anotar((await lanzarWeb({ puerto: puertoWeb, urlApi })).detener);

  const contrasena = randomBytes(18).toString("base64url");
  return {
    urlWeb,
    urlCorreo: `http://${host}:${correo.getMappedPort(PUERTO_WEB_CORREO)}`,
    urlBaseDatos: base.urlBaseDatos,
    contrasena,
    hashContrasena: await hash(contrasena),
    ...(await sembrar(base.urlBaseDatos)),
  };
}

/** A la vez, y anotando cada uno en cuanto arranca: si el otro falla, este también se para. */
async function levantarContenedores(apagado: Apagado) {
  const [base, correo] = await Promise.allSettled([levantarBaseDePruebas(), levantarCorreo()]);
  if (base.status === "fulfilled") {
    apagado.anotar(base.value.detener);
  }
  if (correo.status === "fulfilled") {
    apagado.anotar(async () => void (await correo.value.stop()));
  }
  if (base.status === "rejected") {
    throw base.reason;
  }
  if (correo.status === "rejected") {
    throw correo.reason;
  }
  return { base: base.value, correo: correo.value };
}

const levantarCorreo = (): Promise<StartedTestContainer> =>
  new GenericContainer(IMAGEN_CORREO).withExposedPorts(PUERTO_SMTP, PUERTO_WEB_CORREO).start();

interface DatosApi {
  urlBaseDatos: string;
  puerto: number;
  urlWeb: string;
  smtp: string;
}

/** Sin heredar el entorno de quien lanza las pruebas: un `GOOGLE_*` suelto cambiaría la app. */
const lanzarApi = ({ urlBaseDatos, puerto, urlWeb, smtp }: DatosApi): Promise<Proceso> =>
  lanzar({
    nombre: "La API",
    argumentos: ["--import", "tsx", "src/main.ts"],
    directorio: DIRECTORIO_API,
    entorno: {
      PATH: process.env["PATH"] ?? "",
      DATABASE_URL: urlBaseDatos,
      PUERTO: String(puerto),
      COOKIE_SEGURA: "false",
      ORIGENES_PERMITIDOS: urlWeb,
      URL_APP: urlWeb,
      SMTP_URL: smtp,
      CORREO_REMITENTE: "no-responder@carrousel.test",
      // Todas las pruebas entran desde la misma IP.
      LIMITE_AUTH_POR_MINUTO: "1000",
      NO_COLOR: "1",
    },
    urlListo: `http://127.0.0.1:${puerto}/salud`,
    archivoRegistro: `${DIRECTORIO_REGISTROS}api.log`,
  });

const lanzarWeb = ({ puerto, urlApi }: { puerto: number; urlApi: string }): Promise<Proceso> =>
  lanzar({
    nombre: "La web",
    argumentos: [VITE, "preview", "--host", "127.0.0.1", "--port", String(puerto), "--strictPort"],
    directorio: DIRECTORIO_WEB,
    entorno: { PATH: process.env["PATH"] ?? "", URL_API_LOCAL: urlApi },
    urlListo: `http://127.0.0.1:${puerto}/api/salud`,
    archivoRegistro: `${DIRECTORIO_REGISTROS}web.log`,
  });

/** Una empresa con raíz → rama y un parque de la rama. Las personas las crea cada prueba. */
async function sembrar(urlBaseDatos: string): Promise<Pick<Entorno, "empresa" | "centros" | "parque">> {
  const cliente = new pg.Client({ connectionString: urlBaseDatos });
  await cliente.connect();
  try {
    const unaFila = async <T extends pg.QueryResultRow>(sql: string, parametros: unknown[]): Promise<T> => {
      const { rows } = await cliente.query<T>(sql, parametros);
      const fila = rows[0];
      if (!fila) {
        throw new Error(`No se pudo sembrar: ${sql}`);
      }
      return fila;
    };
    const empresa = await unaFila<{ id: string; zona: string }>(
      "INSERT INTO empresa (codigo, nombre) VALUES ($1, 'Jardines E2E') RETURNING id, zona_horaria AS zona",
      [CODIGO_EMPRESA],
    );
    const centro = async (codigo: string, nombre: string, padre: string | null) => {
      const { id } = await unaFila<{ id: string }>(
        "INSERT INTO centro_costo (empresa_id, codigo, nombre, padre_id) VALUES ($1, $2, $3, $4) RETURNING id",
        [empresa.id, codigo, nombre, padre],
      );
      return { id, codigo, nombre };
    };
    const raiz = await centro("CC-DIR", "Dirección", null);
    const rama = await centro("CC-JAR", "Jardines", raiz.id);
    // El sistema habilita la rama en el parque como su centro principal.
    await unaFila(
      `INSERT INTO parque (empresa_id, codigo, nombre, latitud, longitud, radio_metros, centro_costo_id)
       VALUES ($1, 'P-CENTRAL', $2, $3, $4, $5, $6) RETURNING id`,
      [empresa.id, PARQUE.nombre, PARQUE.latitud, PARQUE.longitud, PARQUE.radioMetros, rama.id],
    );
    return { empresa: { ...empresa, codigo: CODIGO_EMPRESA }, centros: { raiz, rama }, parque: PARQUE };
  } finally {
    await cliente.end();
  }
}
