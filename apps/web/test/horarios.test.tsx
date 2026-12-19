import { screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f4a${String(n).padStart(2, "0")}`;
const turno = (dia: number, cambios: object = {}) => ({
  dia,
  entrada: "08:00",
  salida: "17:00",
  toleranciaEntrada: 10,
  toleranciaSalida: 15,
  ...cambios,
});
const NOCTURNO = turno(7, { entrada: "22:00", salida: "06:00" });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });

const empleado = (respuestas: object = {}) =>
  simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL), ...respuestas });

describe("B1: horario de hoy", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  // Lunes 14 a las 21:00 en la empresa; ya es martes en UTC y en el teléfono.
  const esLunesEnLaEmpresa = () => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T03:00:00Z") });
  const deHoy = async () => (await screen.findByRole("heading", { name: "Horario de hoy" })).parentElement as HTMLElement;

  it("RN-33: muestra el turno y las tolerancias del día de la empresa, no del teléfono", async () => {
    esLunesEnLaEmpresa();
    empleado({ "GET /horario": exito([turno(1), turno(2, { entrada: "09:00" })]) });
    const persona = abrir();
    const seccion = await deHoy();
    expect(await within(seccion).findByText("08:00 – 17:00")).toBeInTheDocument();
    expect(seccion).toHaveTextContent("Tolerancia: 10 min al entrar y 15 min al salir");
    await persona.click(within(seccion).getByRole("link", { name: "Ver mi horario" }));
    expect(await titulo("Mi horario")).toBeInTheDocument();
  });

  it("dice que hoy no hay horario", async () => {
    esLunesEnLaEmpresa();
    empleado({ "GET /horario": exito([turno(2)]) });
    abrir();
    expect(await within(await deHoy()).findByText("Hoy no tienes horario.")).toBeInTheDocument();
  });

  it("si el horario no carga, se puede marcar igual", async () => {
    empleado({ "GET /horario": fallo("ERROR_INTERNO") });
    abrir();
    expect(await within(await deHoy()).findByRole("button", { name: "Reintentar" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Marcar entrada" })).toBeInTheDocument();
  });
});

describe("B6: mi horario", () => {
  const dias = async () => within(await screen.findByRole("list", { name: "Semana" })).getAllByRole("listitem");

  it("muestra los 7 días, con tolerancias y el aviso de turno nocturno", async () => {
    empleado({ "GET /horario": exito([turno(1), NOCTURNO]) });
    abrir("/horario");
    const [lunes, martes, ...resto] = await dias();
    expect(lunes).toHaveTextContent(/^Lunes08:00 – 17:00Tolerancia: 10 min al entrar y 15 min al salir$/);
    expect(martes).toHaveTextContent(/^MartesSin turno$/);
    expect(resto).toHaveLength(5);
    expect(resto[4]).toHaveTextContent("Domingo22:00 – 06:00");
    expect(resto[4]).toHaveTextContent("Turno nocturno: termina el lunes.");
  });

  it("RNF-14: un cambio del admin aparece sin recargar", async () => {
    const api = empleado();
    abrir("/horario");
    expect((await dias())[0]).toHaveTextContent("Sin turno");
    api.responder({ "GET /horario": exito([turno(1)]) });
    canalAbierto().avisar({ tema: "horarios", propio: true });
    await waitFor(async () => expect((await dias())[0]).toHaveTextContent("08:00 – 17:00"));
  });
});

describe("C5: horarios del equipo", () => {
  const CENTRO = { id: id(10), codigo: "CC-1", nombre: "Jardines" };
  const ANA = { id: id(1), nombre: "Ana López", centro: CENTRO, diasConHorario: 2 };
  const JOSE = { id: id(2), nombre: "José Núñez", centro: CENTRO, diasConHorario: 0 };
  const DE_ANA = `/equipo/${ANA.id}/horario`;
  const admin = (respuestas: object = {}) =>
    simularApi({
      "GET /auth/estado": exito({ estado: "activo", rol: "admin" }),
      "GET /yo": exito({ ...PERFIL, rol: "admin" }),
      "GET /equipo": exito([ANA, JOSE]),
      [`GET ${DE_ANA}`]: exito([turno(1), NOCTURNO]),
      ...respuestas,
    });
  const lista = () => screen.findByRole("list", { name: "Personas" });
  const abrirHorarioDe = async (persona: UserEvent, nombre = "Ana López") => {
    await persona.click(await screen.findByRole("button", { name: new RegExp(nombre) }));
    await screen.findByRole("group", { name: "Lunes" });
  };
  const dia = (nombre: string) => within(screen.getByRole("group", { name: nombre }));
  const alternar = (persona: UserEvent, nombre: string) =>
    persona.click(dia(nombre).getByRole("checkbox", { name: "Con turno" }));
  const escribir = async (persona: UserEvent, nombre: string, campo: string, valor: string) => {
    const entrada = dia(nombre).getByLabelText(campo);
    await persona.clear(entrada);
    await persona.type(entrada, valor);
  };
  const guardar = (persona: UserEvent) => persona.click(screen.getByRole("button", { name: "Guardar horario" }));

  it("desde Equipo se llega a la lista, que dice quién no tiene horario", async () => {
    admin();
    const persona = abrir("/equipo");
    await persona.click(await screen.findByRole("link", { name: "Horarios" }));
    expect(await titulo("Horarios")).toBeInTheDocument();
    const [ana, jose] = within(await lista()).getAllByRole("listitem");
    expect(ana).toHaveTextContent("Ana LópezJardines (CC-1)2 días con turno");
    expect(jose).toHaveTextContent("José NúñezJardines (CC-1)Sin horario");
  });

  it("busca por nombre sin fijarse en tildes ni mayúsculas", async () => {
    admin();
    const persona = abrir("/equipo/horarios");
    await persona.type(await screen.findByLabelText("Buscar por nombre"), " jose nun");
    expect(within(await lista()).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /José/ })).toBeInTheDocument();
    await persona.type(screen.getByLabelText("Buscar por nombre"), "x");
    expect(screen.getByText("Nadie de tu equipo se llama así.")).toBeInTheDocument();
  });

  it("cambia un turno, quita otro y añade uno: envía la semana entera y vuelve a la lista", async () => {
    const api = admin({ [`PUT ${DE_ANA}`]: exito([]) });
    const persona = abrir("/equipo/horarios");
    await abrirHorarioDe(persona);
    expect(await titulo("Horario de Ana López")).toBeInTheDocument();
    await escribir(persona, "Lunes", "Entrada", "07:30");
    await escribir(persona, "Lunes", "Tolerancia al entrar (min)", "0");
    await alternar(persona, "Domingo");
    // Al añadir un día se propone el turno anterior, con lo que se acaba de cambiar.
    await alternar(persona, "Miércoles");
    await escribir(persona, "Miércoles", "Salida", "12:00");
    api.responder({ "GET /equipo": exito([{ ...ANA, diasConHorario: 5 }, JOSE]) });
    await guardar(persona);
    expect(await screen.findByText("Guardaste el horario de Ana López.")).toBeInTheDocument();
    const nuevo = turno(1, { entrada: "07:30", toleranciaEntrada: 0 });
    expect(api.enviado(`PUT ${DE_ANA}`)).toEqual([{ dias: [nuevo, { ...nuevo, dia: 3, salida: "12:00" }] }]);
    expect(await screen.findByText("5 días con turno")).toBeInTheDocument();
  });

  it("sin turno anterior que copiar, pide las horas y propone 10 minutos de tolerancia", async () => {
    const api = admin({ [`GET ${DE_ANA}`]: exito([]), [`PUT ${DE_ANA}`]: exito([]) });
    const persona = abrir("/equipo/horarios");
    await abrirHorarioDe(persona);
    await alternar(persona, "Martes");
    await guardar(persona);
    expect(api.enviado(`PUT ${DE_ANA}`)).toEqual([]);
    await escribir(persona, "Martes", "Entrada", "22:00");
    await escribir(persona, "Martes", "Salida", "06:00");
    expect(dia("Martes").getByText("Turno nocturno: termina el miércoles.")).toBeInTheDocument();
    await guardar(persona);
    await screen.findByText("Guardaste el horario de Ana López.");
    const martes = turno(2, { entrada: "22:00", salida: "06:00", toleranciaSalida: 10 });
    expect(api.enviado(`PUT ${DE_ANA}`)).toEqual([{ dias: [martes] }]);
  });

  it("volver a activar un día recupera el turno que tenía guardado", async () => {
    admin();
    const persona = abrir("/equipo/horarios");
    await abrirHorarioDe(persona);
    await alternar(persona, "Domingo");
    expect(dia("Domingo").queryByLabelText("Entrada")).not.toBeInTheDocument();
    await alternar(persona, "Domingo");
    expect(dia("Domingo").getByLabelText("Entrada")).toHaveValue("22:00");
  });

  it.each([
    ["Salida", "08:00"],
    ["Tolerancia al salir (min)", "241"],
  ])("no envía un turno imposible: %s a %s", async (campo, valor) => {
    const api = admin();
    const persona = abrir("/equipo/horarios");
    await abrirHorarioDe(persona);
    await escribir(persona, "Lunes", campo, valor);
    await guardar(persona);
    if (campo === "Salida") {
      expect(screen.getByRole("alert")).toHaveTextContent("El lunes empieza y termina a la misma hora.");
    }
    expect(api.enviado(`PUT ${DE_ANA}`)).toEqual([]);
  });

  it("RNF-14: si otro admin lo cambia mientras tanto, actualiza los días que no se han tocado", async () => {
    const api = admin({ [`PUT ${DE_ANA}`]: exito([]) });
    const persona = abrir("/equipo/horarios");
    await abrirHorarioDe(persona);
    await escribir(persona, "Lunes", "Salida", "16:00");
    api.responder({ [`GET ${DE_ANA}`]: exito([turno(1, { salida: "20:00" }), turno(5)]) });
    canalAbierto().avisar({ tema: "horarios", propio: false });
    expect(await dia("Viernes").findByLabelText("Entrada")).toHaveValue("08:00");
    expect(dia("Lunes").getByLabelText("Salida")).toHaveValue("16:00");
    await guardar(persona);
    await screen.findByText("Guardaste el horario de Ana López.");
    expect(api.enviado(`PUT ${DE_ANA}`)).toEqual([{ dias: [turno(1, { salida: "16:00" }), turno(5)] }]);
  });

  it("RNF-14: la lista se actualiza sola, también si el horario que cambia es el del propio admin", async () => {
    const api = admin();
    abrir("/equipo/horarios");
    await lista();
    api.responder({ "GET /equipo": exito([{ ...ANA, diasConHorario: 1 }, JOSE]) });
    canalAbierto().avisar({ tema: "horarios", propio: true });
    expect(await screen.findByText("1 día con turno")).toBeInTheDocument();
  });

  it("al volver a abrirlo no enseña el horario anterior mientras carga el actual", async () => {
    const api = admin();
    const persona = abrir("/equipo/horarios");
    await abrirHorarioDe(persona);
    await persona.click(screen.getByRole("button", { name: "Volver" }));
    let responder: (cuerpo: unknown) => void = () => undefined;
    api.responder({ [`GET ${DE_ANA}`]: new Promise((resolver) => (responder = resolver)) });
    await persona.click(await screen.findByRole("button", { name: /Ana López/ }));
    expect(await titulo("Horario de Ana López")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Lunes" })).not.toBeInTheDocument();
    responder(exito([turno(3)]));
    expect(await screen.findByRole("group", { name: "Miércoles" })).toBeInTheDocument();
    expect(dia("Lunes").queryByLabelText("Entrada")).not.toBeInTheDocument();
  });

  it("si falla al guardar, lo dice y conserva lo escrito", async () => {
    admin({ [`PUT ${DE_ANA}`]: fallo("NO_ENCONTRADO") });
    const persona = abrir("/equipo/horarios");
    await abrirHorarioDe(persona);
    await escribir(persona, "Lunes", "Salida", "16:00");
    await guardar(persona);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(dia("Lunes").getByLabelText("Salida")).toHaveValue("16:00");
  });

  it("si el admin ya salió, el resultado no le cierra lo que abriera después", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    const api = admin({
      [`PUT ${DE_ANA}`]: new Promise((resolver) => (responder = resolver)),
      [`GET /equipo/${JOSE.id}/horario`]: exito([]),
    });
    const persona = abrir("/equipo/horarios");
    await abrirHorarioDe(persona);
    await guardar(persona);
    await persona.click(screen.getByRole("button", { name: "Volver" }));
    await abrirHorarioDe(persona, "José Núñez");
    const antes = api.enviado("GET /equipo").length;
    responder(exito([]));
    await waitFor(() => expect(api.enviado("GET /equipo").length).toBeGreaterThan(antes));
    expect(screen.getByRole("heading", { level: 1, name: "Horario de José Núñez" })).toBeInTheDocument();
  });

  it("RP-01: un empleado no llega a la pantalla", async () => {
    const api = empleado();
    abrir("/equipo/horarios");
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(api.enviado("GET /equipo")).toEqual([]);
  });
});
