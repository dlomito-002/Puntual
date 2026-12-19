import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, simularApi } from "./apoyo.js";

const CENTRO = { latitud: 14.6349, longitud: -90.5069 };
const PARQUE = { id: "5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f1a21", nombre: "Parque Central", radioMetros: 100, ...CENTRO };
const OTRO = { ...PARQUE, id: "5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f1a22", nombre: "Parque Norte" };
const jornada = (cambios: object = {}) => ({
  id: "5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f1a31",
  parque: { id: PARQUE.id, nombre: PARQUE.nombre },
  entradaEn: "2026-12-17T14:00:00.000Z",
  entradaDentro: true,
  salidaEn: null,
  salidaDentro: null,
  ...cambios,
});
const CERRADA = { salidaEn: "2026-12-17T23:05:00.000Z", salidaDentro: true };
const resumen = (actual: object | null = null, ultimas: object[] = []) =>
  exito({
    minutos: { hoy: 425, semana: 1500, mes: 6000 },
    actual,
    ultimas: ultimas.map((ultima) => ({ ...ultima, incidencias: [], ajustada: false })),
  });

/** Posición a tantos metros al norte del parque. */
const a = (metros: number) => ({ latitude: CENTRO.latitud + metros / 111_195, longitude: CENTRO.longitud, accuracy: 12 });

let gps: (bien: PositionCallback, mal: PositionErrorCallback) => void;
const pedirPosicion = vi.fn<Geolocation["getCurrentPosition"]>((bien, mal) => gps(bien, mal ?? (() => undefined)));
const situar = (coords: ReturnType<typeof a>) => {
  gps = (bien) => bien({ coords } as GeolocationPosition);
};

beforeEach(() => {
  pedirPosicion.mockClear();
  situar(a(20));
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: pedirPosicion } });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "geolocation");
});

const base = (respuestas: object) =>
  simularApi({
    "GET /auth/estado": estado("activo"),
    "GET /yo": exito(PERFIL),
    "GET /parques": exito([PARQUE]),
    "GET /jornadas/resumen": resumen(),
    ...respuestas,
  });
const boton = (name: string) => screen.findByRole("button", { name });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });

describe("B1: inicio", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-17T17:30:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("RN-33: muestra las horas y los marcajes en la zona de la empresa", async () => {
    base({
      "GET /jornadas/resumen": resumen(null, [
        jornada(CERRADA),
        jornada({ id: OTRO.id, entradaEn: "2026-12-16T04:00:00.000Z", entradaDentro: false, salidaEn: "2026-12-16T12:00:00.000Z", salidaDentro: false }),
      ]),
    });
    abrir();
    expect(await screen.findByText("7 h 05 min")).toBeInTheDocument();
    const [normal, nocturna] = screen.getAllByRole("listitem");
    // 14:00 UTC son las 08:00 en Guatemala.
    expect(normal).toHaveTextContent(/jue, 17 dic, 08:00 – 17:05.*9 h 05 min/);
    expect(normal).not.toHaveTextContent("fuera");
    expect(nocturna).toHaveTextContent(/mar, 15 dic, 22:00 – mié, 16 dic, 06:00/);
    expect(nocturna).toHaveTextContent("Entrada y salida fuera del parque");
    expect(screen.getByRole("link", { name: "Marcar entrada" })).toHaveAttribute("href", "/marcar");
  });

  it("con una jornada en curso muestra el tiempo transcurrido y avisa de que aún no suma", async () => {
    base({ "GET /jornadas/resumen": resumen(jornada(), [jornada()]) });
    abrir();
    expect(await screen.findByText("3 h 30 min")).toBeInTheDocument();
    expect(screen.getByText(/se suma al marcar la salida/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Marcar salida" })).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("en curso");
    vi.setSystemTime(new Date("2026-12-17T17:31:00Z"));
    expect(await screen.findByText("3 h 31 min", {}, { timeout: 20_000 })).toBeInTheDocument();
  }, 30_000);

  it("sin datos todavía lo explica, y un fallo se puede reintentar", async () => {
    const api = base({ "GET /jornadas/resumen": fallo("ERROR_INTERNO") });
    const persona = abrir();
    await screen.findByRole("alert");
    api.responder({ "GET /jornadas/resumen": resumen() });
    await persona.click(await boton("Reintentar"));
    expect(await screen.findByText("Aquí aparecerán tus entradas y salidas.")).toBeInTheDocument();
  });
});

describe("B2: marcar la entrada", () => {
  it("dentro del parque marca con un solo toque, con la posición del GPS", async () => {
    const api = base({ "POST /jornadas/entrada": exito(jornada()) });
    const persona = abrir("/marcar");
    const marcar = await boton("Marcar entrada");
    // RNF-18: el permiso se pide al marcar, no al abrir.
    expect(pedirPosicion).not.toHaveBeenCalled();
    api.responder({ "GET /jornadas/resumen": resumen(jornada()) });
    await persona.click(marcar);
    expect(await titulo("Entrada marcada")).toBeInTheDocument();
    expect(screen.getByText(/Entrada a las 08:00 en Parque Central, dentro del parque/)).toBeInTheDocument();
    expect(screen.getByText(/Estás a 20 m del centro/)).toBeInTheDocument();
    expect(api.enviado("POST /jornadas/entrada")).toEqual([
      { parqueId: PARQUE.id, latitud: a(20).latitude, longitud: CENTRO.longitud, precisionMetros: 12 },
    ]);
    expect(pedirPosicion.mock.calls[0]?.[2]).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });

    await persona.click(screen.getByRole("link", { name: "Marcar" }));
    expect(await titulo("Marcar salida")).toBeInTheDocument();
  });

  it("con varios parques hay que elegir uno", async () => {
    const api = base({ "GET /parques": exito([PARQUE, OTRO]), "POST /jornadas/entrada": exito(jornada()) });
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    expect(pedirPosicion).not.toHaveBeenCalled();
    await persona.selectOptions(screen.getByLabelText("Parque"), "Parque Norte");
    await persona.click(await boton("Marcar entrada"));
    await titulo("Entrada marcada");
    expect(api.enviado("POST /jornadas/entrada")).toMatchObject([{ parqueId: OTRO.id }]);
  });

  it("RN-13: si parece fuera avisa antes, pero deja marcar y decide el servidor", async () => {
    situar(a(230));
    const api = base({ "POST /jornadas/entrada": exito(jornada({ entradaDentro: false })) });
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    expect(await titulo("Parece que estás fuera")).toBeInTheDocument();
    expect(screen.getByText(/Estás a 230 m del centro de Parque Central/)).toBeInTheDocument();
    expect(api.enviado("POST /jornadas/entrada")).toEqual([]);
    await persona.click(await boton("Marcar entrada de todas formas"));
    expect(await screen.findByText(/Quedó registrada fuera del parque/)).toBeInTheDocument();
    expect(api.enviado("POST /jornadas/entrada")).toHaveLength(1);
  });

  it("tras el aviso se puede volver a ubicar o cancelar", async () => {
    situar(a(230));
    const api = base({ "POST /jornadas/entrada": exito(jornada()) });
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    await persona.click(await boton("Cancelar"));
    await persona.click(await boton("Marcar entrada"));
    situar(a(10));
    await persona.click(await boton("Volver a ubicarme"));
    expect(await titulo("Entrada marcada")).toBeInTheDocument();
    expect(api.enviado("POST /jornadas/entrada")).toMatchObject([{ latitud: a(10).latitude }]);
  });

  it.each([
    [1, /no tiene permiso para ver tu ubicación/],
    [2, /no encuentra tu ubicación/],
    [3, /tardando demasiado/],
  ])("RNF-18: sin ubicación (código %s) lo explica y no marca", async (code, mensaje) => {
    gps = (_bien, mal) => mal({ code } as GeolocationPositionError);
    const api = base({});
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    expect(await screen.findByRole("alert")).toHaveTextContent(mensaje);
    expect(api.enviado("POST /jornadas/entrada")).toEqual([]);
  });

  it("RNF-18: en un dispositivo sin GPS lo explica", async () => {
    Reflect.deleteProperty(navigator, "geolocation");
    base({});
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este dispositivo no puede dar tu ubicación");
  });

  it("mientras busca la ubicación, otro toque no marca dos veces", async () => {
    gps = () => undefined;
    base({});
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    await persona.click(await boton("Buscando tu ubicación…"));
    expect(pedirPosicion).toHaveBeenCalledTimes(1);
  });

  it("RN-15: si ya había una jornada abierta, lo dice y pasa a ofrecer la salida", async () => {
    const api = base({ "POST /jornadas/entrada": fallo("JORNADA_ABIERTA") });
    const persona = abrir("/marcar");
    const marcar = await boton("Marcar entrada");
    api.responder({ "GET /jornadas/resumen": resumen(jornada()) });
    await persona.click(marcar);
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya tienes una jornada abierta");
    expect(await boton("Marcar salida")).toBeInTheDocument();
  });

  it("sin parques a su alcance lo explica", async () => {
    base({ "GET /parques": exito([]) });
    abrir("/marcar");
    expect(await screen.findByText(/No tienes ningún parque disponible/)).toBeInTheDocument();
  });

  it("si no llega la lista de parques, se puede reintentar", async () => {
    const api = base({ "GET /parques": fallo("ERROR_INTERNO") });
    const persona = abrir("/marcar");
    await boton("Reintentar");
    api.responder({ "GET /parques": exito([PARQUE]) });
    await persona.click(await boton("Reintentar"));
    expect(await boton("Marcar entrada")).toBeInTheDocument();
  });
});

describe("B2: marcar la salida", () => {
  it.each([
    ["el parque ya no está disponible (RN-17)", exito([])],
    ["la lista de parques no llega", fallo("ERROR_INTERNO")],
  ])("se puede aunque %s, sin aviso previo", async (_caso, parques) => {
    situar(a(5000));
    const api = base({
      "GET /parques": parques,
      "GET /jornadas/resumen": resumen(jornada()),
      "POST /jornadas/salida": exito(jornada({ ...CERRADA, salidaDentro: false })),
    });
    const persona = abrir("/marcar");
    expect(await screen.findByText(/a las 08:00/)).toBeInTheDocument();
    await persona.click(await boton("Marcar salida"));
    expect(await titulo("Salida marcada")).toBeInTheDocument();
    expect(screen.getByText(/Salida a las 17:05 en Parque Central. Quedó registrada fuera/)).toBeInTheDocument();
    expect(api.enviado("POST /jornadas/salida")).toEqual([
      { latitud: a(5000).latitude, longitud: CENTRO.longitud, precisionMetros: 12 },
    ]);
  });

  it("al terminar, el inicio muestra los datos nuevos", async () => {
    const api = base({ "GET /jornadas/resumen": resumen(jornada()), "POST /jornadas/salida": exito(jornada(CERRADA)) });
    const persona = abrir("/marcar");
    const marcar = await boton("Marcar salida");
    api.responder({ "GET /jornadas/resumen": resumen(null, [jornada(CERRADA)]) });
    await persona.click(marcar);
    await persona.click(await screen.findByRole("link", { name: "Ir al inicio" }));
    await waitFor(() => expect(screen.getByText("No tienes ninguna jornada en curso.")).toBeInTheDocument());
  });
});

describe("B2: lo que se envía es lo que la persona tocó", () => {
  /** El GPS responde cuando la prueba quiera. */
  function gpsLento() {
    let soltar = (): void => undefined;
    gps = (bien) => {
      soltar = () => bien({ coords: a(10) } as GeolocationPosition);
    };
    return () => act(() => soltar());
  }
  const refrescar = () => act(async () => void window.dispatchEvent(new Event("visibilitychange")));

  it("si la jornada se cierra en otro dispositivo mientras busca el GPS, no abre una nueva", async () => {
    const soltar = gpsLento();
    const api = base({ "GET /jornadas/resumen": resumen(jornada()), "POST /jornadas/salida": fallo("SIN_JORNADA_ABIERTA") });
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar salida"));
    api.responder({ "GET /jornadas/resumen": resumen(null, [jornada(CERRADA)]) });
    const antes = api.enviado("GET /jornadas/resumen").length;
    await refrescar();
    await waitFor(() => expect(api.enviado("GET /jornadas/resumen").length).toBeGreaterThan(antes));
    await soltar();
    expect(await screen.findByRole("alert")).toHaveTextContent("No tienes ninguna jornada abierta");
    expect(api.enviado("POST /jornadas/salida")).toHaveLength(1);
    expect(api.enviado("POST /jornadas/entrada")).toEqual([]);
  });

  it("no se puede cambiar de parque mientras busca el GPS", async () => {
    gpsLento();
    base({ "GET /parques": exito([PARQUE, OTRO]) });
    const persona = abrir("/marcar");
    await persona.selectOptions(await screen.findByLabelText("Parque"), "Parque Norte");
    await persona.click(await boton("Marcar entrada"));
    expect(screen.getByLabelText("Parque")).toBeDisabled();
    expect(screen.getByLabelText("Parque")).toHaveDisplayValue("Parque Norte");
  });

  it("si la persona sale de la pantalla antes de que responda el GPS, no marca", async () => {
    const soltar = gpsLento();
    const api = base({ "POST /jornadas/entrada": exito(jornada()) });
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    await persona.click(screen.getByRole("link", { name: "Inicio" }));
    await titulo("Inicio");
    await soltar();
    expect(api.enviado("POST /jornadas/entrada")).toEqual([]);
  });

  it("RNF-13: el aviso de «fuera» no sirve para enviar más tarde una posición vieja", async () => {
    situar(a(230));
    const api = base({ "POST /jornadas/entrada": exito(jornada()) });
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    const confirmar = await boton("Marcar entrada de todas formas");
    situar(a(10));
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10 * 60_000);
    await persona.click(confirmar);
    vi.restoreAllMocks();
    await titulo("Entrada marcada");
    expect(api.enviado("POST /jornadas/entrada")).toMatchObject([{ latitud: a(10).latitude }]);
  });
});

describe("B2: la red se corta al enviar", () => {
  const CORTE = new Error("corte");

  it("la entrada sí llegó: al comprobar la muestra como marcada, sin enviarla otra vez", async () => {
    const api = base({ "POST /jornadas/entrada": CORTE });
    const persona = abrir("/marcar");
    const marcar = await boton("Marcar entrada");
    api.responder({ "GET /jornadas/resumen": resumen(jornada()) });
    await persona.click(marcar);
    expect(await titulo("Sin confirmar")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Marcar/ })).not.toBeInTheDocument();
    await persona.click(await boton("Comprobar"));
    expect(await titulo("Entrada marcada")).toBeInTheDocument();
    expect(api.enviado("POST /jornadas/entrada")).toHaveLength(1);
  });

  it("la salida sí llegó: nunca ofrece una entrada por sorpresa", async () => {
    const api = base({ "GET /jornadas/resumen": resumen(jornada()), "POST /jornadas/salida": CORTE });
    const persona = abrir("/marcar");
    const marcar = await boton("Marcar salida");
    api.responder({ "GET /jornadas/resumen": resumen(null, [jornada(CERRADA)]) });
    await persona.click(marcar);
    expect(await titulo("Sin confirmar")).toBeInTheDocument();
    await persona.click(await boton("Comprobar"));
    expect(await titulo("Salida marcada")).toBeInTheDocument();
  });

  it("no llegó: lo dice y deja intentarlo de nuevo", async () => {
    const api = base({ "POST /jornadas/entrada": CORTE });
    const persona = abrir("/marcar");
    await persona.click(await boton("Marcar entrada"));
    await titulo("Sin confirmar");
    api.responder({ "GET /jornadas/resumen": CORTE });
    await persona.click(await boton("Comprobar"));
    expect(await screen.findByRole("alert", {}, { timeout: 8000 })).toHaveTextContent("No hay conexión");
    api.responder({ "GET /jornadas/resumen": resumen(), "POST /jornadas/entrada": exito(jornada()) });
    await persona.click(await boton("Comprobar"));
    expect(await screen.findByText(/no llegó a registrarse/)).toBeInTheDocument();
    await persona.click(await boton("Marcar entrada"));
    expect(await titulo("Entrada marcada")).toBeInTheDocument();
  }, 20_000);
});
