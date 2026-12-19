import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f5a${String(n).padStart(2, "0")}`;
const CENTRO = { id: id(10), codigo: "CC-1", nombre: "Jardines" };
const LUIS = { id: id(1), nombre: "Luis Paz" };
const EVA = { id: id(2), nombre: "Eva Ruiz" };
/** Lunes 14 de 08:25 a 18:05 en la empresa (UTC-6). */
const TARDE = {
  id: id(20),
  empleado: LUIS,
  parque: { id: id(30), nombre: "Parque Central" },
  entradaEn: "2026-12-14T14:25:00.000Z",
  entradaDentro: true,
  salidaEn: "2026-12-15T00:05:00.000Z",
  salidaDentro: true,
  programada: { entrada: "2026-12-14T14:00:00.000Z", salida: "2026-12-14T23:00:00.000Z" },
  minutosExtra: 65,
  incidencias: [{ tipo: "llegada_tarde", minutos: 25, detalle: null }],
  ajustada: false,
  version: "marcada",
};
const EN_CURSO = {
  ...TARDE,
  id: id(21),
  empleado: EVA,
  entradaEn: "2026-12-15T14:00:00.000Z",
  salidaEn: null,
  salidaDentro: null,
  programada: null,
  minutosExtra: 0,
  incidencias: [],
};
const pagina = (jornadas: object[], siguiente: string | null = null) => exito({ jornadas, siguiente });
const admin = (respuestas: object = {}) =>
  simularApi({
    "GET /auth/estado": exito({ estado: "activo", rol: "admin" }),
    "GET /yo": exito({ ...PERFIL, rol: "admin" }),
    "GET /equipo": exito([LUIS, EVA].map((persona) => ({ ...persona, centro: CENTRO, diasConHorario: 5 }))),
    "GET /equipo/jornadas": pagina([EN_CURSO, TARDE]),
    ...respuestas,
  });
const RUTA = "/equipo/cumplimiento";
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });
const filas = async () => within(await screen.findByRole("list", { name: "Jornadas" })).getAllByRole("listitem");

describe("C4: cumplimiento del equipo", () => {
  it("desde Equipo se ven las jornadas con su horario, sus incidencias y sus minutos extra", async () => {
    admin();
    const persona = abrir("/equipo");
    await persona.click(await screen.findByRole("link", { name: "Cumplimiento" }));
    expect(await titulo("Cumplimiento")).toBeInTheDocument();
    const [enCurso, tarde] = await filas();
    expect(enCurso).toHaveTextContent("Eva Ruiz");
    expect(enCurso).toHaveTextContent("mar, 15 dic, 08:00 – en curso");
    expect(enCurso).toHaveTextContent("Sin horario ese día");
    expect(enCurso).not.toHaveTextContent("extra");
    expect(tarde).toHaveTextContent("Luis Paz");
    expect(tarde).toHaveTextContent("lun, 14 dic, 08:25 – 18:05 (9 h 40 min)");
    expect(tarde).toHaveTextContent("Parque Central");
    expect(tarde).toHaveTextContent("Horario: 08:00 – 17:00");
    expect(tarde).toHaveTextContent("Llegada tarde: 25 min");
    expect(tarde).toHaveTextContent("Tiempo extra: 1 h 05 min");
  });

  it.each([
    [{ tipo: "llegada_tarde", minutos: 0, detalle: null }, "Llegada tarde: menos de 1 min"],
    [{ tipo: "salida_temprana", minutos: 75, detalle: null }, "Salida temprana: 1 h 15 min"],
    [{ tipo: "parque_distinto", minutos: null, detalle: null }, "Parque de otro centro de costo"],
    [
      { tipo: "gps_impreciso", minutos: null, detalle: "entrada 300 m, máximo 100 m" },
      "GPS impreciso (entrada 300 m, máximo 100 m)",
    ],
  ])("explica cada incidencia: %o", async (incidencia, texto) => {
    admin({ "GET /equipo/jornadas": pagina([{ ...TARDE, incidencias: [incidencia] }]) });
    abrir(RUTA);
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  it("también señala los marcajes fuera del parque", async () => {
    admin({ "GET /equipo/jornadas": pagina([{ ...TARDE, salidaDentro: false }]) });
    abrir(RUTA);
    expect(await screen.findByText("Salida fuera del parque")).toBeInTheDocument();
  });

  it("filtra por persona y por lo que hay que revisar", async () => {
    admin({
      [`GET /equipo/jornadas?persona=${EVA.id}`]: pagina([EN_CURSO]),
      [`GET /equipo/jornadas?persona=${EVA.id}&revisar=true`]: pagina([]),
      "GET /equipo/jornadas?revisar=true": pagina([TARDE]),
    });
    const persona = abrir(RUTA);
    await filas();
    await persona.selectOptions(screen.getByLabelText("Persona"), "Eva Ruiz, Jardines");
    await waitFor(async () => expect(await filas()).toHaveLength(1));
    expect(screen.getByRole("list", { name: "Jornadas" })).toHaveTextContent("Eva Ruiz");
    await persona.click(screen.getByLabelText("Solo con incidencias o fuera del parque"));
    expect(await screen.findByText("No hay jornadas que mostrar.")).toBeInTheDocument();
    await persona.selectOptions(screen.getByLabelText("Persona"), "Todo el equipo");
    expect((await filas())[0]).toHaveTextContent("Luis Paz");
  });

  it("el filtro sigue puesto al volver de otra pantalla, y una persona que ya no está no filtra", async () => {
    const api = admin({ [`GET /equipo/jornadas?persona=${EVA.id}&revisar=true`]: pagina([EN_CURSO]) });
    abrir(`${RUTA}?persona=${EVA.id}&revisar=true`);
    expect(await filas()).toHaveLength(1);
    expect(screen.getByLabelText("Persona")).toHaveValue(EVA.id);
    expect(screen.getByLabelText("Solo con incidencias o fuera del parque")).toBeChecked();
    cleanup();
    abrir(`${RUTA}?persona=${id(99)}`);
    expect(await filas()).toHaveLength(2);
    expect(screen.getByLabelText("Persona")).toHaveValue("");
    expect(api.enviado("GET /equipo/jornadas")).not.toEqual([]);
  });

  it("carga más a petición, y si falla conserva lo que había y deja reintentar", async () => {
    const MAS = "GET /equipo/jornadas?antes=cursor-1";
    const api = admin({ "GET /equipo/jornadas": pagina([EN_CURSO], "cursor-1"), [MAS]: fallo("ERROR_INTERNO") });
    const persona = abrir(RUTA);
    expect(await filas()).toHaveLength(1);
    await persona.click(screen.getByRole("button", { name: "Ver más" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(await filas()).toHaveLength(1);
    api.responder({ [MAS]: pagina([TARDE]) });
    await persona.click(screen.getByRole("button", { name: "Ver más" }));
    await waitFor(async () => expect(await filas()).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Ver más" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("RNF-14: con varias páginas cargadas, un marcaje nuevo no hace desaparecer ninguna jornada", async () => {
    const VIEJA = { ...TARDE, id: id(22) };
    const api = admin({
      "GET /equipo/jornadas": pagina([TARDE], "cursor-1"),
      "GET /equipo/jornadas?antes=cursor-1": pagina([VIEJA]),
    });
    const persona = abrir(RUTA);
    await persona.click(await screen.findByRole("button", { name: "Ver más" }));
    await waitFor(async () => expect(await filas()).toHaveLength(2));
    // La nueva empuja a la segunda página la que cerraba la primera.
    api.responder({
      "GET /equipo/jornadas": pagina([EN_CURSO], "cursor-0"),
      "GET /equipo/jornadas?antes=cursor-0": pagina([TARDE, VIEJA]),
    });
    canalAbierto().avisar({ tema: "jornadas", propio: false });
    await waitFor(async () => expect(await filas()).toHaveLength(3));
  });

  it.each([false, true])("RNF-14: un marcaje del equipo aparece sin recargar (propio: %s)", async (propio) => {
    const api = admin({ "GET /equipo/jornadas": pagina([TARDE]) });
    abrir(RUTA);
    expect(await filas()).toHaveLength(1);
    api.responder({ "GET /equipo/jornadas": pagina([EN_CURSO, TARDE]) });
    canalAbierto().avisar({ tema: "jornadas", propio });
    await waitFor(async () => expect(await filas()).toHaveLength(2));
  });

  it("RP-01: un empleado no llega a la pantalla", async () => {
    const api = simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
    abrir(RUTA);
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(api.enviado("GET /equipo/jornadas")).toEqual([]);
  });
});

describe("B1: mis incidencias", () => {
  it("cada marcaje del inicio dice las suyas", async () => {
    simularApi({
      "GET /auth/estado": estado("activo"),
      "GET /yo": exito(PERFIL),
      "GET /jornadas/resumen": exito({ minutos: { hoy: 0, semana: 0, mes: 0 }, actual: null, ultimas: [TARDE] }),
    });
    abrir();
    expect(await screen.findByText("Llegada tarde: 25 min")).toBeInTheDocument();
  });
});
