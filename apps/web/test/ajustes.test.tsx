import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f6a${String(n).padStart(2, "0")}`;
/** Lunes 14 de 08:25:40 a 17:00:10 en la empresa (UTC-6). */
const TARDE = {
  id: id(20),
  empleado: { id: id(1), nombre: "Luis Paz" },
  parque: { id: id(30), nombre: "Parque Central" },
  entradaEn: "2026-12-14T14:25:40.000Z",
  entradaDentro: true,
  salidaEn: "2026-12-14T23:00:10.000Z",
  salidaDentro: true,
  programada: { entrada: "2026-12-14T14:00:00.000Z", salida: "2026-12-14T23:00:00.000Z" },
  minutosExtra: 0,
  incidencias: [{ tipo: "llegada_tarde", minutos: 25, detalle: null }],
  ajustada: false,
  version: "marcada",
};
const ABIERTA = { ...TARDE, salidaEn: null, salidaDentro: null, incidencias: [], version: "marcada:abierta" };
const AJUSTADA = { ...TARDE, entradaEn: "2026-12-14T14:00:00.000Z", incidencias: [], ajustada: true, version: id(40) };
const HISTORIAL = {
  empleado: "Luis Paz",
  parque: "Parque Central",
  ajustes: [
    {
      id: id(41),
      motivo: "Se quedó a cerrar",
      autor: "Marta Jefa",
      creadoEn: "2026-12-16T15:00:00.000Z",
      anterior: { entradaEn: "2026-12-14T14:00:00.000Z", salidaEn: null, incidencias: [] },
      nueva: { entradaEn: "2026-12-14T14:00:00.000Z", salidaEn: "2026-12-14T23:30:00.000Z" },
    },
    {
      id: id(40),
      motivo: "El GPS no cargaba",
      autor: "Ana López",
      creadoEn: "2026-12-15T16:05:00.000Z",
      anterior: {
        entradaEn: "2026-12-14T14:25:40.000Z",
        salidaEn: null,
        incidencias: [{ tipo: "llegada_tarde", minutos: 25, detalle: null }],
      },
      nueva: { entradaEn: "2026-12-14T14:00:00.000Z", salidaEn: null },
    },
  ],
};
const AJUSTAR = `POST /equipo/jornadas/${TARDE.id}/ajuste`;
const VER = `GET /jornadas/${TARDE.id}/ajustes`;
const RUTA = "/equipo/cumplimiento";
const pagina = (...jornadas: object[]) => exito({ jornadas, siguiente: null });
const admin = (respuestas: object = {}) =>
  simularApi({
    "GET /auth/estado": exito({ estado: "activo", rol: "admin" }),
    "GET /yo": exito({ ...PERFIL, rol: "admin" }),
    "GET /equipo": exito([{ ...TARDE.empleado, centro: { id: id(10), codigo: "CC-1", nombre: "Jardines" }, diasConHorario: 5 }]),
    "GET /equipo/jornadas": pagina(TARDE),
    [AJUSTAR]: exito({ id: id(40) }),
    ...respuestas,
  });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });
const abrirAjuste = async () => {
  const persona = abrir(RUTA);
  await persona.click(await screen.findByRole("button", { name: /^Ajustar la jornada de Luis Paz, lun, 14 dic, 08:25/ }));
  await titulo("Ajustar jornada");
  return persona;
};
const escribir = async (persona: Awaited<ReturnType<typeof abrirAjuste>>, campo: string, texto: string) => {
  await persona.clear(screen.getByLabelText(campo));
  await persona.type(screen.getByLabelText(campo), texto);
};
const guardar = (persona: Awaited<ReturnType<typeof abrirAjuste>>) =>
  persona.click(screen.getByRole("button", { name: "Guardar ajuste" }));

describe("C4: ajustar una jornada", () => {
  it("RN-33: se corrige en la hora de la empresa, y solo viaja lo que se cambia", async () => {
    const api = admin();
    const persona = await abrirAjuste();
    expect(screen.getByText(/Luis Paz/)).toBeInTheDocument();
    expect(screen.getByLabelText("Entrada")).toHaveValue("2026-12-14T08:25");
    expect(screen.getByLabelText("Salida")).toHaveValue("2026-12-14T17:00");
    await escribir(persona, "Entrada", "2026-12-14T08:00");
    expect(screen.getByText("Quedará así: lun, 14 dic, 08:00 – 17:00 (9 h 00 min)")).toBeInTheDocument();
    await persona.type(screen.getByLabelText("Motivo"), "El GPS no cargaba");
    api.responder({ "GET /equipo/jornadas": pagina(AJUSTADA) });
    await guardar(persona);
    expect(await screen.findByText("Ajustaste la jornada de Luis Paz.")).toBeInTheDocument();
    expect(api.enviado(AJUSTAR)).toEqual([
      { version: "marcada", entradaEn: "2026-12-14T14:00:00.000Z", motivo: "El GPS no cargaba" },
    ]);
    expect(await titulo("Cumplimiento")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /^Ver ajustes/ })).toBeInTheDocument();
    expect(screen.queryByText("Llegada tarde: 25 min")).not.toBeInTheDocument();
  });

  it("C7: si la zona de la empresa cambia mientras se escribe, se guardan las horas que se ven", async () => {
    const api = admin();
    const persona = await abrirAjuste();
    await escribir(persona, "Entrada", "2026-12-14T08:00");
    api.responder({
      "GET /yo": exito({ ...PERFIL, rol: "admin", empresa: { ...PERFIL.empresa, zonaHoraria: "America/Bogota" } }),
    });
    const antes = api.enviado("GET /yo").length;
    canalAbierto().avisar({ tema: "empresa", propio: false });
    await waitFor(() => expect(api.enviado("GET /yo").length).toBeGreaterThan(antes));
    await persona.type(screen.getByLabelText("Motivo"), "El GPS no cargaba");
    expect(screen.getByText("Quedará así: lun, 14 dic, 08:00 – 17:00 (9 h 00 min)")).toBeInTheDocument();
    await guardar(persona);
    await screen.findByText("Ajustaste la jornada de Luis Paz.");
    expect(api.enviado(AJUSTAR)).toEqual([
      { version: "marcada", entradaEn: "2026-12-14T14:00:00.000Z", motivo: "El GPS no cargaba" },
    ]);
  });

  it("cierra una jornada abierta; la salida es opcional mientras siga en curso", async () => {
    const api = admin({ "GET /equipo/jornadas": pagina(ABIERTA) });
    const persona = await abrirAjuste();
    expect(screen.getByLabelText("Salida")).toHaveValue("");
    expect(screen.getByLabelText("Salida")).not.toBeRequired();
    expect(screen.getByText("Quedará así: lun, 14 dic, 08:25 – en curso")).toBeInTheDocument();
    await persona.type(screen.getByLabelText("Salida"), "2026-12-14T12:00");
    await persona.type(screen.getByLabelText("Motivo"), "Causó baja");
    await guardar(persona);
    expect(await titulo("Cumplimiento")).toBeInTheDocument();
    expect(api.enviado(AJUSTAR)).toEqual([
      { version: "marcada:abierta", salidaEn: "2026-12-14T18:00:00.000Z", motivo: "Causó baja" },
    ]);
  });

  it("una jornada cerrada no se puede reabrir, y el motivo es obligatorio", async () => {
    const api = admin();
    const persona = await abrirAjuste();
    expect(screen.getByLabelText("Salida")).toBeRequired();
    expect(screen.getByLabelText("Motivo")).toBeRequired();
    await escribir(persona, "Entrada", "2026-12-14T08:00");
    await persona.type(screen.getByLabelText("Motivo"), "   ");
    await guardar(persona);
    expect(screen.getByLabelText("Motivo")).toBeInvalid();
    expect(api.enviado(AJUSTAR)).toEqual([]);
  });

  it("si no vale, explica por qué y conserva lo escrito", async () => {
    const api = admin({ [AJUSTAR]: fallo("JORNADA_SOLAPADA") });
    const persona = await abrirAjuste();
    await escribir(persona, "Salida", "2026-12-14T07:00");
    expect(screen.queryByText(/Quedará así/)).not.toBeInTheDocument();
    await persona.type(screen.getByLabelText("Motivo"), "Corrección");
    await guardar(persona);
    expect(await screen.findByRole("alert")).toHaveTextContent("Esas horas se cruzan con otra jornada de la misma persona.");
    expect(screen.getByLabelText("Salida")).toHaveValue("2026-12-14T07:00");
    expect(screen.getByLabelText("Motivo")).toHaveValue("Corrección");
    expect(api.enviado(AJUSTAR)).toHaveLength(1);
  });

  it("mientras se escribe, un aviso no cambia lo que se está ajustando: se envía la versión que se vio", async () => {
    const api = admin();
    const persona = await abrirAjuste();
    const antes = api.enviado("GET /equipo/jornadas").length;
    api.responder({ "GET /equipo/jornadas": pagina({ ...TARDE, version: id(50) }), [AJUSTAR]: fallo("JORNADA_CAMBIADA") });
    await persona.type(screen.getByLabelText("Motivo"), "Corrección");
    canalAbierto().avisar({ tema: "jornadas", propio: false });
    await escribir(persona, "Entrada", "2026-12-14T08:00");
    await guardar(persona);
    expect(await screen.findByRole("alert")).toHaveTextContent("La jornada cambió mientras la ajustabas.");
    expect(api.enviado(AJUSTAR)).toMatchObject([{ version: "marcada" }]);
    // Al volver, la lista ya está al día y el siguiente intento parte de ella.
    await persona.click(screen.getByRole("button", { name: "Volver" }));
    await waitFor(() => expect(api.enviado("GET /equipo/jornadas").length).toBeGreaterThan(antes));
    api.responder({ [AJUSTAR]: exito({ id: id(40) }) });
    await persona.click(await screen.findByRole("button", { name: /^Ajustar/ }));
    await escribir(persona, "Entrada", "2026-12-14T08:00");
    await persona.type(screen.getByLabelText("Motivo"), "Corrección");
    await guardar(persona);
    await waitFor(() => expect(api.enviado(AJUSTAR)).toHaveLength(2));
    expect(api.enviado(AJUSTAR)[1]).toMatchObject({ version: id(50) });
  });

  it("volver no envía nada, y el resultado anterior se quita al empezar otro ajuste", async () => {
    const api = admin();
    const persona = await abrirAjuste();
    await escribir(persona, "Entrada", "2026-12-14T08:00");
    await persona.type(screen.getByLabelText("Motivo"), "Corrección");
    await guardar(persona);
    expect(await screen.findByText("Ajustaste la jornada de Luis Paz.")).toBeInTheDocument();
    await persona.click(await screen.findByRole("button", { name: /^Ajustar/ }));
    await persona.click(screen.getByRole("button", { name: "Volver" }));
    expect(await titulo("Cumplimiento")).toBeInTheDocument();
    expect(screen.queryByText("Ajustaste la jornada de Luis Paz.")).not.toBeInTheDocument();
    expect(api.enviado(AJUSTAR)).toHaveLength(1);
  });
});

describe("C4: historial de ajustes", () => {
  it("la persona ve qué se cambió en su jornada, quién, cuándo y por qué", async () => {
    simularApi({
      "GET /auth/estado": estado("activo"),
      "GET /yo": exito(PERFIL),
      "GET /jornadas/resumen": exito({
        minutos: { hoy: 0, semana: 0, mes: 0 },
        actual: null,
        ultimas: [AJUSTADA, { ...TARDE, id: id(21) }],
      }),
      [VER]: exito(HISTORIAL),
    });
    const persona = abrir();
    // Solo la ajustada tiene historial que ver.
    await persona.click(await screen.findByRole("link", { name: /^Ver ajustes/ }));
    expect(await titulo("Historial de ajustes")).toBeInTheDocument();
    const [ultimo, primero] = within(await screen.findByRole("list", { name: "Ajustes" })).getAllByRole("listitem");
    expect(ultimo).toHaveTextContent("mié, 16 dic, 09:00");
    expect(ultimo).toHaveTextContent("Marta Jefa");
    expect(ultimo).toHaveTextContent("Se quedó a cerrar");
    expect(ultimo).toHaveTextContent("Antes: lun, 14 dic, 08:00 – en curso");
    expect(ultimo).toHaveTextContent("Después: lun, 14 dic, 08:00 – 17:30");
    expect(ultimo).not.toHaveTextContent("Llegada tarde");
    expect(primero).toHaveTextContent("El GPS no cargaba");
    expect(primero).toHaveTextContent("Llegada tarde: 25 min");
    await persona.click(screen.getByRole("button", { name: "Volver" }));
    expect(await titulo("Inicio")).toBeInTheDocument();
  });

  it("el admin llega desde el cumplimiento y vuelve con su filtro puesto", async () => {
    const FILTRADA = `?persona=${TARDE.empleado.id}`;
    admin({ [`GET /equipo/jornadas${FILTRADA}`]: pagina(AJUSTADA), [VER]: exito(HISTORIAL) });
    const persona = abrir(RUTA);
    await persona.selectOptions(await screen.findByLabelText("Persona"), "Luis Paz, Jardines");
    await persona.click(await screen.findByRole("link", { name: /^Ver ajustes/ }));
    expect(await screen.findByText("Luis Paz")).toBeInTheDocument();
    await persona.click(screen.getByRole("button", { name: "Volver" }));
    expect(await screen.findByLabelText("Persona")).toHaveValue(TARDE.empleado.id);
  });

  it("abierto directamente, «Volver» lleva al inicio; sin ajustes lo dice", async () => {
    admin({ [VER]: exito({ ...HISTORIAL, ajustes: [] }) });
    const persona = abrir(`/jornadas/${TARDE.id}/ajustes`);
    expect(await screen.findByText("Esta jornada no se ha ajustado.")).toBeInTheDocument();
    await persona.click(screen.getByRole("button", { name: "Volver" }));
    expect(await titulo("Inicio")).toBeInTheDocument();
  });

  it.each([false, true])("RNF-14: un ajuste nuevo aparece sin recargar (propio: %s)", async (propio) => {
    const api = admin({ [VER]: exito({ ...HISTORIAL, ajustes: HISTORIAL.ajustes.slice(1) }) });
    abrir(`/jornadas/${TARDE.id}/ajustes`);
    expect(await screen.findByText(/El GPS no cargaba/)).toBeInTheDocument();
    api.responder({ [VER]: exito(HISTORIAL) });
    canalAbierto().avisar({ tema: "jornadas", propio });
    expect(await screen.findByText(/Se quedó a cerrar/)).toBeInTheDocument();
  });

  it("si la jornada no existe o no es de su alcance, lo dice", async () => {
    admin({ [VER]: fallo("NO_ENCONTRADO") });
    abrir(`/jornadas/${TARDE.id}/ajustes`);
    expect(await screen.findByText("El recurso no existe.")).toBeInTheDocument();
  });
});
