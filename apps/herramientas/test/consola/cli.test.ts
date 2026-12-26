import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { ejecutar } from "../../src/consola/cli.js";
import type { Entrada } from "../../src/consola/entrada.js";

const CUENTAS: Readonly<Record<string, { clave: string; estado: unknown }>> = {
  "ana@empresa.com": { clave: "clave-de-ana", estado: { estado: "activo", rol: "admin" } },
  "luis@empresa.com": { clave: "clave-de-luis", estado: { estado: "sin_perfil" } },
  "baja@empresa.com": { clave: "clave-de-baja", estado: { estado: "perfil_inactivo" } },
  // Un proxy que quita Set-Cookie.
  "sin-cookie@empresa.com": { clave: "clave-sin-cookie", estado: { estado: "activo", rol: "empleado" } },
  // Una API que falla al cerrar su sesión.
  "terca@empresa.com": { clave: "clave-terca", estado: { estado: "activo", rol: "empleado" } },
};
const CERRAR_COOKIE = "carrousel_sesion=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; HttpOnly; SameSite=Lax";

interface Recibida {
  readonly que: string;
  readonly cookie: string | undefined;
  readonly origen: string | undefined;
  readonly tipo: string | undefined;
  readonly cuerpo: string;
}

/** Una API con lo justo para iniciar y cerrar sesiones, detrás de /api como en producción. */
function crearApi(alRecibirLenta: () => void = () => undefined) {
  let recibidas: readonly Recibida[] = [];
  let sesiones: ReadonlyMap<string, string> = new Map();
  let emitidas = 0;
  const tokenDe = (cookie: string | undefined) => /(?:^|; )carrousel_sesion=([^;]+)/.exec(cookie ?? "")?.[1];
  const json = (respuesta: ServerResponse, estado: number, cuerpo: unknown, cabeceras: Record<string, string | string[]> = {}) =>
    respuesta.writeHead(estado, { "content-type": "application/json; charset=utf-8", ...cabeceras }).end(JSON.stringify(cuerpo));
  const fallo = (respuesta: ServerResponse, estado: number, codigo: string) => json(respuesta, estado, { ok: false, error: { codigo, mensaje: `Mensaje de ${codigo}.` } });
  const revocar = (cookie: string | undefined) => {
    const token = tokenDe(cookie);
    sesiones = new Map([...sesiones].filter(([clave]) => clave !== token));
  };

  const contestar = (peticion: IncomingMessage, respuesta: ServerResponse, cuerpo: string) => {
    const { cookie } = peticion.headers;
    switch (`${peticion.method} ${peticion.url}`) {
      case "GET /api/salud":
        return json(respuesta, 200, { ok: true, datos: { estado: "ok" } });
      case "POST /api/auth/login": {
        const { email, contrasena } = JSON.parse(cuerpo) as { email: string; contrasena: string };
        const cuenta = CUENTAS[email];
        if (email === "sucia@empresa.com") {
          return fallo(respuesta, 401, "\u001b[31mROJO");
        }
        if (cuenta?.clave !== contrasena) {
          return fallo(respuesta, 401, "CREDENCIALES_INVALIDAS");
        }
        // Como la API: la sesión que traiga la petición deja de valer.
        revocar(cookie);
        emitidas += 1;
        const token = `token-${emitidas}`;
        sesiones = new Map([...sesiones, [token, email]]);
        if (email === "sin-cookie@empresa.com") {
          return json(respuesta, 200, { ok: true, datos: cuenta.estado });
        }
        return json(respuesta, 200, { ok: true, datos: cuenta.estado }, { "set-cookie": `carrousel_sesion=${token}; Max-Age=3600; Path=/; HttpOnly; SameSite=Lax` });
      }
      case "POST /api/auth/logout":
        if (sesiones.get(tokenDe(cookie) ?? "") === "terca@empresa.com") {
          return fallo(respuesta, 503, "ERROR_INTERNO");
        }
        revocar(cookie);
        return json(respuesta, 200, { ok: true, datos: { cerrada: true } }, { "set-cookie": CERRAR_COOKIE });
      case "GET /api/yo": {
        const email = sesiones.get(tokenDe(cookie) ?? "");
        return email === undefined ? fallo(respuesta, 401, "SIN_SESION") : json(respuesta, 200, { ok: true, datos: { email } });
      }
      case "POST /api/eco":
        return json(respuesta, 200, { ok: true, datos: JSON.parse(cuerpo) as unknown });
      case "GET /api/avisos":
        return respuesta.writeHead(200, { "content-type": "text/event-stream" }).write(": pulso\n\n");
      case "GET /api/redirige":
        // Node deja pasar los bytes C1 en una cabecera, y algunas terminales los entienden como escapes.
        return respuesta.writeHead(302, { location: "/api/otra\u009b31m" }).end();
      case "GET /api/largo":
        return respuesta.writeHead(200, { "content-type": "text/html" }).end("x".repeat(5000));
      case "GET /api/rota":
        return peticion.socket.destroy();
      case "GET /api/lenta":
        // No contesta nunca: la consola la corta.
        return alRecibirLenta();
      case "GET /api/escape":
        return respuesta.writeHead(200, { "content-type": "text/plain" }).end("\u001b[2J\u001b]0;falso\u0007hola\u009b31m\tfin");
      case "GET /api/escape-json":
        return fallo(respuesta, 400, "\u001b[2JFALSO");
      case "GET /api/enorme":
        return respuesta.writeHead(200, { "content-type": "text/plain" }).end("x".repeat(6 * 1024 * 1024));
      case "GET /api/larga":
        return json(respuesta, 200, Array.from({ length: 1500 }, (_, numero) => numero));
      default:
        return fallo(respuesta, 404, "NO_ENCONTRADO");
    }
  };

  const servidor: Server = createServer((peticion, respuesta) => {
    let cuerpo = "";
    peticion.on("data", (trozo: Buffer) => (cuerpo += trozo.toString()));
    peticion.on("end", () => {
      const { cookie, origin, "content-type": tipo } = peticion.headers;
      recibidas = [...recibidas, { que: `${peticion.method} ${peticion.url}`, cookie, origen: origin, tipo, cuerpo }];
      contestar(peticion, respuesta, cuerpo);
    });
  });
  return {
    servidor,
    recibidas: () => recibidas,
    abiertas: () => [...sesiones.keys()],
    async abrir(): Promise<string> {
      await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
      return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    },
    async cerrar(): Promise<void> {
      servidor.closeAllConnections();
      await new Promise((fin) => servidor.close(fin));
    },
  };
}

/** Lo que teclea la persona: las órdenes en un orden y las contraseñas en otro. Al acabarse las órdenes, Control+D. */
function teclado(ordenes: readonly string[], claves: readonly (string | null)[] = []) {
  let siguienteOrden = 0;
  let siguienteClave = 0;
  let preguntas: readonly string[] = [];
  let cerrada = false;
  const control = new AbortController();
  const entrada: Entrada = {
    interrupcion: control.signal,
    leerOrden: () => Promise.resolve(control.signal.aborted ? null : (ordenes[siguienteOrden++] ?? null)),
    leerOculto: (pregunta) => {
      preguntas = [...preguntas, pregunta];
      return Promise.resolve(claves[siguienteClave++] ?? null);
    },
    cerrar: () => (cerrada = true),
  };
  return { entrada, preguntas: () => preguntas, cerrada: () => cerrada, interrumpir: () => control.abort() };
}

describe("Consola de pruebas", () => {
  let api: ReturnType<typeof crearApi> | undefined;
  afterEach(async () => {
    await api?.cerrar();
    api = undefined;
  });

  async function lanzar(ordenes: readonly string[], claves: readonly (string | null)[] = [], antesDeTerminar?: () => Promise<void>) {
    let interrumpirTeclado: () => void = () => undefined;
    api = crearApi(() => interrumpirTeclado());
    const url = await api.abrir();
    const { entrada, preguntas, cerrada, interrumpir } = teclado(ordenes, claves);
    interrumpirTeclado = interrumpir;
    const conPausa: Entrada = antesDeTerminar
      ? {
          ...entrada,
          leerOrden: async () => {
            const linea = await entrada.leerOrden();
            if (linea === null) {
              await antesDeTerminar();
            }
            return linea;
          },
        }
      : entrada;
    const lineas: string[] = [];
    const salida = await ejecutar(["--url", url], {}, (linea) => lineas.push(linea), () => conPausa);
    return { salida, lineas, url, preguntas: preguntas(), cerrada: cerrada(), recibidas: api.recibidas() };
  }
  const sinSalud = (recibidas: readonly Recibida[]) => recibidas.filter(({ que }) => que !== "GET /api/salud");

  it("pide --url, la dirección de la app, y https salvo en la propia máquina", async () => {
    const casos: [argumentos: string[], salida: number, texto: string][] = [
      [[], 2, "Uso: pnpm consola --url"],
      [["--ayuda"], 0, "Uso: pnpm consola --url"],
      [["-h"], 0, "Uso: pnpm consola --url"],
      [["--otra"], 2, "Uso: pnpm consola --url"],
      [["--url"], 2, "Uso: pnpm consola --url"],
      [["--url", "ftp://app.ejemplo.com"], 2, "--url es la dirección de la app, sin ruta"],
      [["--url", "https://app.ejemplo.com/api"], 2, "--url es la dirección de la app, sin ruta"],
      [["--url", "http://app.ejemplo.com"], 2, "Sin https, la contraseña y la sesión viajarían a la vista."],
    ];
    for (const [argumentos, esperada, texto] of casos) {
      const lineas: string[] = [];
      let abierta = false;
      const salida = await ejecutar(argumentos, {}, (linea) => lineas.push(linea), () => {
        abierta = true;
        return null;
      });
      expect({ argumentos, salida, abierta, lineas: lineas.join("\n") }).toEqual({
        argumentos,
        salida: esperada,
        abierta: false,
        lineas: expect.stringContaining(texto),
      });
    }
  });

  it("sin una terminal no arranca: no podría pedir la contraseña sin que se vea", async () => {
    for (const url of ["http://localhost:5173", "http://127.0.0.1:5173", "http://[::1]:5173"]) {
      const lineas: string[] = [];
      expect(await ejecutar(["--url", url], {}, (linea) => lineas.push(linea), () => null)).toBe(2);
      expect(lineas).toEqual(["La consola es interactiva: ábrela en una terminal."]);
    }
  });

  it("comprueba que en esa dirección responde la API antes de pedir nada", async () => {
    const pagina = createServer((_peticion, respuesta) => respuesta.writeHead(200, { "content-type": "text/html" }).end("<div id=raiz>"));
    await new Promise<void>((listo) => pagina.listen(0, "127.0.0.1", listo));
    const url = `http://127.0.0.1:${(pagina.address() as AddressInfo).port}`;
    try {
      const lineas: string[] = [];
      const { entrada } = teclado(["GET /yo"]);
      expect(await ejecutar(["--url", url], {}, (linea) => lineas.push(linea), () => entrada)).toBe(1);
      expect(lineas.at(-1)).toBe(`La API no responde en ${url}/api/salud (respondió 200). ¿Es la dirección de la app y el proxy pasa /api a la API?`);
    } finally {
      await new Promise((fin) => pagina.close(fin));
    }
    const lineas: string[] = [];
    expect(await ejecutar(["--url", url], {}, (linea) => lineas.push(linea), () => teclado([]).entrada)).toBe(1);
    expect(lineas.at(-1)).toMatch(/^No se pudo enviar GET \/salud: .*ECONNREFUSED/);
  });

  it("avisa de que un servidor que no es local es real", async () => {
    const lineas: string[] = [];
    expect(await ejecutar(["--url", "https://carrousel.invalid"], {}, (linea) => lineas.push(linea), () => teclado([]).entrada)).toBe(1);
    expect(lineas[0]).toBe("Consola de pruebas contra https://carrousel.invalid/api");
    expect(lineas).toContain("Es un servidor real: lo que envíes cambia sus datos de verdad.");
  });

  it("entra con varias personas a la vez y cada petición va con la sesión de quien se dice", async () => {
    const { salida, lineas, url, preguntas, cerrada, recibidas } = await lanzar(
      ["entrar ana ana@empresa.com", "entrar luis luis@empresa.com", "como ana GET /yo", "como luis GET /yo", "GET /yo"],
      ["clave-de-ana", "clave-de-luis"],
    );
    expect(salida).toBe(0);
    expect(preguntas).toEqual(["Contraseña de ana@empresa.com: ", "Contraseña de luis@empresa.com: "]);
    expect(lineas.join("\n")).not.toContain("clave-de");
    expect(lineas).toEqual([
      `Consola de pruebas contra ${url}/api`,
      "Nada se guarda en disco y al terminar se cierran las sesiones. Escribe «ayuda» para ver las órdenes.",
      "ana ha entrado (rol admin).",
      "luis ha entrado (sin perfil).",
      "200 OK",
      "{",
      '  "ok": true,',
      '  "datos": {',
      '    "email": "ana@empresa.com"',
      "  }",
      "}",
      "200 OK",
      "{",
      '  "ok": true,',
      '  "datos": {',
      '    "email": "luis@empresa.com"',
      "  }",
      "}",
      "401 Unauthorized",
      "{",
      '  "ok": false,',
      '  "error": {',
      '    "codigo": "SIN_SESION",',
      '    "mensaje": "Mensaje de SIN_SESION."',
      "  }",
      "}",
      "Sesiones cerradas: ana, luis.",
    ]);
    const enviadas = sinSalud(recibidas).map(({ que, cookie }) => [que, cookie]);
    expect(enviadas.slice(0, 5)).toEqual([
      ["POST /api/auth/login", undefined],
      ["POST /api/auth/login", undefined],
      ["GET /api/yo", "carrousel_sesion=token-1"],
      ["GET /api/yo", "carrousel_sesion=token-2"],
      ["GET /api/yo", undefined],
    ]);
    // Se cierran a la vez: pueden llegar en cualquier orden.
    expect(enviadas.slice(5).toSorted()).toEqual([
      ["POST /api/auth/logout", "carrousel_sesion=token-1"],
      ["POST /api/auth/logout", "carrousel_sesion=token-2"],
    ]);
    expect(JSON.parse(sinSalud(recibidas)[0]?.cuerpo ?? "")).toEqual({ email: "ana@empresa.com", contrasena: "clave-de-ana" });
    // Sin cuerpo no hay Content-Type: Fastify rechaza un JSON vacío.
    expect(sinSalud(recibidas).map(({ tipo }) => tipo)).toEqual([
      "application/json",
      "application/json",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(api?.abiertas()).toEqual([]);
    expect(cerrada).toBe(true);
  });

  it("con una contraseña incorrecta no entra y lo dice", async () => {
    const { lineas, recibidas } = await lanzar(["entrar ana ana@empresa.com", "como ana GET /yo"], ["otra"]);
    expect(lineas.slice(2)).toEqual([
      "ana no ha entrado: 401 CREDENCIALES_INVALIDAS (Mensaje de CREDENCIALES_INVALIDAS.)",
      "«ana» no ha entrado: usa «entrar ana <correo>».",
    ]);
    expect(sinSalud(recibidas).map(({ que }) => que)).toEqual(["POST /api/auth/login"]);
  });

  it("entrar otra vez con el mismo nombre deja sin valor la sesión anterior", async () => {
    const { lineas, recibidas } = await lanzar(
      ["entrar ana ana@empresa.com", "entrar ana ana@empresa.com", "como ana GET /yo"],
      ["clave-de-ana", "clave-de-ana"],
    );
    expect(sinSalud(recibidas).map(({ que, cookie }) => [que, cookie])).toEqual([
      ["POST /api/auth/login", undefined],
      ["POST /api/auth/login", "carrousel_sesion=token-1"],
      ["GET /api/yo", "carrousel_sesion=token-2"],
      ["POST /api/auth/logout", "carrousel_sesion=token-2"],
    ]);
    expect(lineas.at(-1)).toBe("Sesiones cerradas: ana.");
    expect(api?.abiertas()).toEqual([]);
  });

  it("si no se escribe la contraseña no envía nada", async () => {
    const { lineas, recibidas } = await lanzar(["entrar ana ana@empresa.com", "entrar ana ana@empresa.com"], [null, ""]);
    expect(lineas.slice(2)).toEqual(["Cancelado.", "Cancelado."]);
    expect(sinSalud(recibidas)).toEqual([]);
  });

  it("envía el cuerpo JSON tal cual y sin cabecera Origin, como un servidor", async () => {
    const { lineas, recibidas } = await lanzar(["entrar ana ana@empresa.com", 'como ana POST /eco {"numero": 1, "texto": "á"}'], ["clave-de-ana"]);
    const eco = sinSalud(recibidas)[1];
    expect(eco).toEqual({ que: "POST /api/eco", cookie: "carrousel_sesion=token-1", origen: undefined, tipo: "application/json", cuerpo: '{"numero":1,"texto":"á"}' });
    expect(lineas).toContain('    "texto": "á"');
  });

  it("no envía lo que no entiende ni lo que se sale de la API", async () => {
    const login = ["POST /auth/login {}", "POST /auth/./login {}", "POST /%61uth/login {}", "POST /AUTH//login/ {}", "como ana POST /auth/login?x=1 {}"];
    const { lineas, recibidas } = await lanzar(
      ["entrar ana ana@empresa.com", "hola", "", ...login, "GET /%2e%2e/admin", "GET /equipo/../../admin", "GET /%zz"],
      ["clave-de-ana"],
    );
    expect(lineas.slice(3, -1)).toEqual([
      "No entiendo «hola». Escribe «ayuda» para ver las órdenes.",
      ...login.map(() => "Para iniciar sesión usa «entrar <nombre> <correo>»: así la contraseña no se escribe a la vista."),
      "La ruta /%2e%2e/admin se sale de la API.",
      "La ruta /equipo/../../admin se sale de la API.",
      "404 Not Found",
      "{",
      '  "ok": false,',
      '  "error": {',
      '    "codigo": "NO_ENCONTRADO",',
      '    "mensaje": "Mensaje de NO_ENCONTRADO."',
      "  }",
      "}",
    ]);
    expect(sinSalud(recibidas).map(({ que }) => que)).toEqual(["POST /api/auth/login", "GET /api/%zz", "POST /api/auth/logout"]);
  });

  it("Control+C corta la petición en curso y cierra las sesiones", async () => {
    const { salida, lineas, recibidas } = await lanzar(["entrar ana ana@empresa.com", "como ana GET /lenta", "quienes"], ["clave-de-ana"]);
    expect(lineas.slice(3)).toEqual(["No se pudo enviar GET /lenta: interrumpida", "Sesiones cerradas: ana."]);
    expect(salida).toBe(0);
    expect(sinSalud(recibidas).map(({ que }) => que)).toEqual(["POST /api/auth/login", "GET /api/lenta", "POST /api/auth/logout"]);
    expect(api?.abiertas()).toEqual([]);
  });

  it("si algo falla de forma inesperada, también cierra las sesiones", async () => {
    api = crearApi();
    const url = await api.abrir();
    const { entrada } = teclado(["entrar ana ana@empresa.com", "entrar luis luis@empresa.com"], ["clave-de-ana"]);
    let preguntadas = 0;
    const averiada: Entrada = {
      ...entrada,
      leerOculto: (pregunta) => (++preguntadas === 2 ? Promise.reject(new Error("el teclado se ha roto")) : entrada.leerOculto(pregunta)),
    };
    const lineas: string[] = [];
    expect(await ejecutar(["--url", url], {}, (linea) => lineas.push(linea), () => averiada)).toBe(1);
    expect(lineas.slice(3)).toEqual(["Error inesperado: el teclado se ha roto", "Sesiones cerradas: ana."]);
    expect(api.abiertas()).toEqual([]);
  });

  it("limpia lo que el servidor envía antes de enseñarlo, y no lee más de 5 MB", async () => {
    const { lineas } = await lanzar(["GET /escape", "GET /escape-json", "entrar ana ana@empresa.com", "GET /enorme", "GET /larga"], ["clave-de-ana"]);
    expect(lineas.slice(2, 6)).toEqual(["200 OK", "\uFFFD[2J\uFFFD]0;falso\uFFFDhola\uFFFD31m\tfin", "400 Bad Request", "{"]);
    expect(lineas).toContain('    "codigo": "\\u001b[2JFALSO",');
    // Lo que no es JSON se resume, como siempre, y avisa de que no lo ha leído entero.
    const enorme = lineas.indexOf(`${"x".repeat(2000)}… (${5 * 1024 * 1024 - 2000} caracteres más)`);
    expect(lineas[enorme + 1]).toBe("(La respuesta pasa de 5 MB: no se ha leído el resto.)");
    // «[» y los 999 primeros números.
    expect(lineas.slice(-4)).toEqual(["  997,", "  998,", "… (502 líneas más)", "Sesiones cerradas: ana."]);
  });

  it("limpia también los mensajes de error que enseña al entrar", async () => {
    const { lineas } = await lanzar(["entrar eva sucia@empresa.com"], ["cualquiera"]);
    expect(lineas.slice(2)).toEqual(["eva no ha entrado: 401 \uFFFD[31mROJO (Mensaje de \uFFFD[31mROJO.)"]);
  });

  it("salir cierra la sesión de esa persona y solo la suya", async () => {
    const { lineas, recibidas } = await lanzar(
      ["entrar ana ana@empresa.com", "entrar luis luis@empresa.com", "salir ana", "como ana GET /yo", "salir ana", "quienes"],
      ["clave-de-ana", "clave-de-luis"],
    );
    expect(lineas.slice(4)).toEqual([
      "ana ha salido.",
      "«ana» no ha entrado: usa «entrar ana <correo>».",
      "«ana» no ha entrado.",
      "  luis  luis@empresa.com",
      "Sesiones cerradas: luis.",
    ]);
    expect(sinSalud(recibidas).filter(({ que }) => que === "POST /api/auth/logout").map(({ cookie }) => cookie)).toEqual([
      "carrousel_sesion=token-1",
      "carrousel_sesion=token-2",
    ]);
  });

  it("si la API no da la cookie de sesión, lo dice y no se queda con nada", async () => {
    const { lineas } = await lanzar(["entrar eva sin-cookie@empresa.com", "quienes"], ["clave-sin-cookie"]);
    expect(lineas.slice(2)).toEqual(["La API no ha dado la cookie de sesión de eva, así que no se puede cerrar: caducará sola. ¿El proxy quita Set-Cookie?", "Nadie ha entrado todavía."]);
  });

  it("si la API no cierra una sesión, la conserva para volver a probar", async () => {
    const { salida, lineas } = await lanzar(["entrar terca terca@empresa.com", "salir terca", "quienes", "entrar baja baja@empresa.com"], [
      "clave-terca",
      "clave-de-baja",
    ]);
    expect(lineas.slice(2)).toEqual([
      "terca ha entrado (rol empleado).",
      "No se pudo cerrar la sesión de terca: 503 ERROR_INTERNO (Mensaje de ERROR_INTERNO.)",
      "La sesión de terca sigue abierta: vuelve a probar con «salir terca».",
      "  terca  terca@empresa.com",
      "baja ha entrado (de baja).",
      "No se pudo cerrar la sesión de terca: 503 ERROR_INTERNO (Mensaje de ERROR_INTERNO.)",
      "Siguen abiertas hasta que caduquen: terca.",
    ]);
    expect(salida).toBe(1);
  });

  it("si la API cierra la sesión, la consola la olvida", async () => {
    const { lineas, recibidas } = await lanzar(["entrar ana ana@empresa.com", "como ana POST /auth/logout", "quienes"], ["clave-de-ana"]);
    expect(lineas).toContain("La sesión de ana se ha cerrado: para seguir, «entrar ana <correo>».");
    expect(lineas.slice(-1)).toEqual(["Nadie ha entrado todavía."]);
    expect(sinSalud(recibidas).map(({ que }) => que)).toEqual(["POST /api/auth/login", "POST /api/auth/logout"]);
  });

  it("al terminar avisa de las sesiones que no pudo cerrar", async () => {
    const { salida, lineas } = await lanzar(["entrar ana ana@empresa.com"], ["clave-de-ana"], async () => {
      await api?.cerrar();
    });
    expect(salida).toBe(1);
    // El motivo depende del sistema: ECONNREFUSED, o «other side closed» si fetch reutiliza la conexión.
    expect(lineas.at(-2)).toMatch(/^No se pudo enviar POST \/auth\/logout: \S/);
    expect(lineas.at(-1)).toBe("Siguen abiertas hasta que caduquen: ana.");
  });

  it("si la API corta una petición, lo explica y sigue", async () => {
    const { lineas } = await lanzar(["GET /rota", "GET /yo"]);
    expect(lineas[2]).toMatch(/^No se pudo enviar GET \/rota: /);
    expect(lineas[3]).toBe("401 Unauthorized");
  });

  it("no se queda colgada con el canal de avisos, y enseña las redirecciones y lo que no es JSON", async () => {
    const { lineas } = await lanzar(["GET /avisos", "GET /redirige", "GET /largo"]);
    expect(lineas.slice(2)).toEqual([
      "200 OK",
      "Es el canal de avisos en tiempo real: la consola no lo sigue.",
      "302 Found",
      "Redirige a /api/otra\uFFFD31m",
      "200 OK",
      `${"x".repeat(2000)}… (3000 caracteres más)`,
    ]);
  });

  it("quienes dice con quién se ha entrado, y ayuda, qué se puede hacer", async () => {
    const { lineas } = await lanzar(["quienes", "ayuda", "entrar ana ana@empresa.com", "entrar luisa luis@empresa.com", "quienes"], [
      "clave-de-ana",
      "clave-de-luis",
    ]);
    expect(lineas[2]).toBe("Nadie ha entrado todavía.");
    expect(lineas.join("\n")).toContain("como <nombre> <MÉTODO> <ruta> [JSON]");
    expect(lineas.slice(-3)).toEqual(["  ana    ana@empresa.com", "  luisa  luis@empresa.com", "Sesiones cerradas: ana, luisa."]);
  });
});
