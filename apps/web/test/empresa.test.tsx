import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { zonasPorRegion } from "../src/presentacion/admin/zonas.js";
import { abrir, estado, exito, fallo, PERFIL, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const GUARDADA = { zonaHoraria: "America/Guatemala", precisionGpsMaxima: 100 };
const RUTA = "/equipo/empresa";
const GUARDAR = "PATCH /empresa";
const TITULO = "Configuración de la empresa";

const admin = (respuestas: object = {}) =>
  simularApi({
    "GET /auth/estado": exito({ estado: "activo", rol: "admin" }),
    "GET /yo": exito({ ...PERFIL, rol: "admin" }),
    "GET /empresa": exito(GUARDADA),
    ...respuestas,
  });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });
const zona = () => screen.findByLabelText("Zona horaria");
const precision = () => screen.findByLabelText("Precisión máxima del GPS (metros)");
const guardar = (persona: ReturnType<typeof abrir>) => persona.click(screen.getByRole("button", { name: "Guardar" }));

describe("C7: configuración de la empresa", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("desde Equipo se llega a la pantalla, con lo que hay guardado", async () => {
    admin();
    const persona = abrir("/equipo");
    await persona.click(await screen.findByRole("link", { name: TITULO }));
    expect(await titulo(TITULO)).toBeInTheDocument();
    expect(await zona()).toHaveValue("America/Guatemala");
    expect(await zona()).toHaveDisplayValue("Guatemala");
    expect(await precision()).toHaveValue(100);
  });

  it("cambia la zona: dice qué hora es allí y qué implica, y envía solo eso", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T03:05:00Z") });
    const nueva = { ...GUARDADA, zonaHoraria: "America/Bogota" };
    const api = admin({ [GUARDAR]: exito(nueva) });
    const persona = abrir(RUTA);
    expect(await screen.findByText(/Ahora son las 21:05/)).toBeInTheDocument();
    expect(screen.queryByText(/Al guardar/)).not.toBeInTheDocument();
    await persona.selectOptions(await zona(), "Bogota");
    expect(screen.getByText(/Ahora son las 22:05/)).toBeInTheDocument();
    expect(screen.getByText(/Al guardar, toda la empresa verá las horas en la zona nueva/)).toBeInTheDocument();
    await guardar(persona);
    expect(await screen.findByText("Configuración guardada.")).toBeInTheDocument();
    expect(api.enviado(GUARDAR)).toEqual([{ zonaHoraria: "America/Bogota" }]);
    expect(await zona()).toHaveValue("America/Bogota");
    expect(screen.queryByText(/Al guardar/)).not.toBeInTheDocument();
    await persona.selectOptions(await zona(), "Guatemala");
    expect(screen.queryByText("Configuración guardada.")).not.toBeInTheDocument();
    expect(screen.getByText(/Al guardar/)).toBeInTheDocument();
    await persona.selectOptions(await zona(), "Bogota");
    expect(screen.queryByText(/Al guardar/)).not.toBeInTheDocument();
  });

  it("mientras guarda no se puede cambiar nada: no iría en lo que se envió", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    admin({ [GUARDAR]: new Promise((resolver) => (responder = resolver)) });
    const persona = abrir(RUTA);
    await persona.selectOptions(await zona(), "Bogota");
    await guardar(persona);
    expect(await zona()).toBeDisabled();
    expect(await precision()).toBeDisabled();
    responder(exito({ ...GUARDADA, zonaHoraria: "America/Bogota" }));
    await screen.findByText("Configuración guardada.");
    expect(await zona()).toBeEnabled();
  });

  it("cambia el umbral del GPS, y el aviso de guardado se quita al volver a editar", async () => {
    const api = admin({ [GUARDAR]: exito({ ...GUARDADA, precisionGpsMaxima: 50 }) });
    const persona = abrir(RUTA);
    await persona.clear(await precision());
    await persona.type(await precision(), "50");
    await guardar(persona);
    expect(await screen.findByText("Configuración guardada.")).toBeInTheDocument();
    expect(api.enviado(GUARDAR)).toEqual([{ precisionGpsMaxima: 50 }]);
    expect(await precision()).toHaveValue(50);
    await persona.type(await precision(), "0");
    expect(screen.queryByText("Configuración guardada.")).not.toBeInTheDocument();
  });

  it.each(["9", "1001", "50.5", ""])("no envía un umbral de «%s» metros", async (metros) => {
    const api = admin();
    const persona = abrir(RUTA);
    await persona.clear(await precision());
    if (metros) {
      await persona.type(await precision(), metros);
    }
    await guardar(persona);
    expect(await precision()).toBeInvalid();
    expect(api.enviado(GUARDAR)).toEqual([]);
  });

  it("si falla, dice por qué y conserva lo elegido", async () => {
    admin({ [GUARDAR]: fallo("ZONA_INVALIDA") });
    const persona = abrir(RUTA);
    await persona.selectOptions(await zona(), "Bogota");
    await guardar(persona);
    expect(await screen.findByRole("alert")).toHaveTextContent("El servidor no reconoce esa zona horaria. Elige otra.");
    expect(await zona()).toHaveValue("America/Bogota");
  });

  it("RNF-14: si otro admin la cambia, lo que no se ha tocado se actualiza y lo demás se conserva", async () => {
    const api = admin();
    const persona = abrir(RUTA);
    await persona.clear(await precision());
    await persona.type(await precision(), "30");
    api.responder({ "GET /empresa": exito({ zonaHoraria: "America/Bogota", precisionGpsMaxima: 200 }) });
    canalAbierto().avisar({ tema: "empresa", propio: false });
    await waitFor(async () => expect(await zona()).toHaveValue("America/Bogota"));
    expect(await precision()).toHaveValue(30);
  });

  it("RN-33 / RNF-14: al cambiar la zona, las horas y los totales de todos se actualizan sin recargar", async () => {
    const jornada = {
      id: "5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f7a01",
      parque: { id: "5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f7a02", nombre: "Parque Central" },
      entradaEn: "2026-12-14T14:00:00.000Z",
      entradaDentro: true,
      salidaEn: "2026-12-14T23:00:00.000Z",
      salidaDentro: true,
      incidencias: [],
      ajustada: false,
    };
    const resumen = (hoy: number) => exito({ minutos: { hoy, semana: 540, mes: 540 }, actual: null, ultimas: [jornada] });
    const api = simularApi({
      "GET /auth/estado": estado("activo"),
      "GET /yo": exito(PERFIL),
      "GET /jornadas/resumen": resumen(0),
    });
    abrir();
    expect(await screen.findByText("lun, 14 dic, 08:00 – 17:00")).toBeInTheDocument();
    expect(screen.getByText("0 h 00 min")).toBeInTheDocument();
    api.responder({
      "GET /yo": exito({ ...PERFIL, empresa: { ...PERFIL.empresa, zonaHoraria: "America/Bogota" } }),
      "GET /jornadas/resumen": resumen(60),
    });
    canalAbierto().avisar({ tema: "empresa", propio: false });
    expect(await screen.findByText("lun, 14 dic, 09:00 – 18:00")).toBeInTheDocument();
    expect(await screen.findByText("1 h 00 min")).toBeInTheDocument();
  });

  it("RP-01: un empleado no llega a la pantalla", async () => {
    const api = simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
    abrir(RUTA);
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(api.enviado("GET /empresa")).toEqual([]);
  });
});

describe("C7: lista de zonas horarias", () => {
  const region = (nombre: string, actual = "America/Guatemala") =>
    zonasPorRegion(actual).find((grupo) => grupo.nombre === nombre)?.zonas ?? [];

  it("van agrupadas por región y ordenadas por ciudad", () => {
    const america = region("América");
    expect(america).toContainEqual({ valor: "America/Mexico_City", texto: "Mexico City" });
    expect(america).toContainEqual({ valor: "America/Argentina/Ushuaia", texto: "Argentina / Ushuaia" });
    const textos = america.map(({ texto }) => texto);
    expect(textos).toEqual([...textos].sort((a, b) => a.localeCompare(b, "es")));
    expect(zonasPorRegion("America/Guatemala").map(({ nombre }) => nombre)).toEqual([
      "África",
      "América",
      "Antártida",
      "Ártico",
      "Asia",
      "Atlántico",
      "Australia",
      "Europa",
      "Índico",
      "Pacífico",
    ]);
  });

  it("incluye siempre la guardada, aunque el dispositivo la llame de otra forma, y sin repetirla", () => {
    expect(region("Otras", "UTC")).toEqual([{ valor: "UTC", texto: "UTC" }]);
    expect(region("América").filter(({ valor }) => valor === "America/Guatemala")).toHaveLength(1);
  });

  it("la pantalla la muestra elegida", async () => {
    admin({ "GET /empresa": exito({ ...GUARDADA, zonaHoraria: "UTC" }) });
    abrir(RUTA);
    expect(await zona()).toHaveValue("UTC");
    expect(within(await zona()).getByRole("group", { name: "Otras" })).toBeInTheDocument();
  });
});
