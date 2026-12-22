import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { crearEntrada, type Entrada } from "../../src/consola/entrada.js";

const FLECHA_ARRIBA = "\u001b[A";
const CONTROL_C = "\u0003";
const CONTROL_D = "\u0004";

describe("Lo que se teclea en la consola", () => {
  let entrada: Entrada | undefined;
  afterEach(() => entrada?.cerrar());

  function abrir() {
    const teclado = new PassThrough();
    const pantalla = new PassThrough();
    let visto = "";
    pantalla.on("data", (trozo: Buffer) => (visto += trozo.toString()));
    entrada = crearEntrada(teclado, pantalla, "carrousel> ");
    /** Pide algo y teclea la respuesta cuando ya se está esperando, como una persona. */
    const teclear = <T>(leer: Promise<T>, teclas: string): Promise<T> => {
      teclado.write(teclas);
      return leer;
    };
    return { entrada, teclear, visto: () => visto };
  }

  it("lee una orden por línea, con su indicador", async () => {
    const { entrada, teclear, visto } = abrir();
    expect(await teclear(entrada.leerOrden(), "como ana GET /yo\r")).toBe("como ana GET /yo");
    expect(visto()).toContain("carrousel> ");
  });

  it("la contraseña no se ve al teclearla ni queda en el historial", async () => {
    const { entrada, teclear, visto } = abrir();
    expect(await teclear(entrada.leerOrden(), "entrar ana ana@empresa.com\r")).toBe("entrar ana ana@empresa.com");
    expect(await teclear(entrada.leerOculto("Contraseña de ana@empresa.com: "), "secreta-1234\r")).toBe("secreta-1234");
    expect(visto()).toContain("Contraseña de ana@empresa.com: ");
    expect(visto()).not.toContain("secreta");
    // La flecha arriba recupera la orden anterior, no la contraseña.
    expect(await teclear(entrada.leerOrden(), `${FLECHA_ARRIBA}\r`)).toBe("entrar ana ana@empresa.com");
    expect(visto()).not.toContain("secreta");
  });

  it("Control+C deja de pedir la contraseña y la consola sigue", async () => {
    const { entrada, teclear } = abrir();
    expect(await teclear(entrada.leerOculto("Contraseña: "), `a medias${CONTROL_C}`)).toBeNull();
    expect(await teclear(entrada.leerOrden(), "quienes\r")).toBe("quienes");
  });

  it("Control+D o Control+C en el indicador terminan", async () => {
    const primera = abrir();
    expect(await primera.teclear(primera.entrada.leerOrden(), CONTROL_D)).toBeNull();
    primera.entrada.cerrar();
    const segunda = abrir();
    expect(await segunda.teclear(segunda.entrada.leerOrden(), CONTROL_C)).toBeNull();
  });

  it("Control+C mientras corre una petición, sin nada que preguntar, también termina", async () => {
    const { entrada, teclear } = abrir();
    expect(await teclear(entrada.leerOrden(), "como ana GET /lenta\r")).toBe("como ana GET /lenta");
    expect(entrada.interrupcion.aborted).toBe(false);
    teclear(Promise.resolve(), CONTROL_C);
    await new Promise((listo) => setImmediate(listo));
    expect(entrada.interrupcion.aborted).toBe(true);
    expect(await entrada.leerOrden()).toBeNull();
  });

  it("después de Control+D no vuelve a preguntar", async () => {
    const { entrada, teclear } = abrir();
    expect(await teclear(entrada.leerOrden(), CONTROL_D)).toBeNull();
    expect(await entrada.leerOrden()).toBeNull();
  });

  it("pedir la contraseña no cuenta como terminar", async () => {
    const { entrada, teclear } = abrir();
    expect(await teclear(entrada.leerOrden(), "entrar ana ana@empresa.com\r")).toBe("entrar ana ana@empresa.com");
    expect(await teclear(entrada.leerOculto("Contraseña: "), "secreta\r")).toBe("secreta");
    expect(entrada.interrupcion.aborted).toBe(false);
  });

  it("una orden con una contraseña escrita no queda en el historial", async () => {
    const { entrada, teclear } = abrir();
    const cambiar = 'como ana POST /auth/contrasena {"actual": "vieja-1234", "nueva": "nueva-1234"}';
    expect(await teclear(entrada.leerOrden(), "quienes\r")).toBe("quienes");
    expect(await teclear(entrada.leerOrden(), `${cambiar}\r`)).toBe(cambiar);
    // La flecha arriba da la última que se recuerda: si la guardara, sería la de la contraseña.
    expect(await teclear(entrada.leerOrden(), `${FLECHA_ARRIBA}\r`)).toBe("quienes");
    expect(await teclear(entrada.leerOrden(), "como ana POST /auth/registro {\"contraseña\": \"x\"}\r")).toMatch(/contraseña/);
    expect(await teclear(entrada.leerOrden(), `${FLECHA_ARRIBA}\r`)).toBe("quienes");
  });

  it("muchas órdenes seguidas no acumulan escuchas", async () => {
    const { entrada, teclear } = abrir();
    const avisos: Error[] = [];
    const avisar = (aviso: Error) => avisos.push(aviso);
    process.on("warning", avisar);
    try {
      for (let vez = 0; vez < 15; vez++) {
        expect(await teclear(entrada.leerOrden(), `orden ${vez}\r`)).toBe(`orden ${vez}`);
      }
      await new Promise((listo) => setImmediate(listo));
      expect(avisos.map(({ name }) => name)).not.toContain("MaxListenersExceededWarning");
    } finally {
      process.off("warning", avisar);
    }
  });
});
