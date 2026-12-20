import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f3b${String(n).padStart(2, "0")}`;
const CENTRAL = { id: id(1), nombre: "Parque Central" };
const JARDINES = { id: id(11), codigo: "CC-1", nombre: "Jardines" };
const EVENTOS = { id: id(12), codigo: "CC-2", nombre: "Eventos" };
const MOTIVO = "Cierre del evento del sábado";
/** Turno hasta las 17:00 del lunes 14 en Guatemala (UTC-6) que se alargó hasta las 18:05:42. */
const DETECTADA = {
  id: id(30),
  parque: CENTRAL,
  entradaEn: "2026-12-14T14:00:20.500Z",
  salidaEn: "2026-12-15T00:05:42.250Z",
  inicio: "2026-12-14T23:00:42.250Z",
  fin: "2026-12-15T00:05:42.250Z",
};
const SOLICITUD = {
  id: id(20),
  inicio: DETECTADA.inicio,
  fin: DETECTADA.fin,
  parque: CENTRAL,
  centro: JARDINES,
  jornadaId: DETECTADA.id,
  justificacion: MOTIVO,
  estado: "pendiente",
  comentario: null,
  creadaEn: "2026-12-15T03:00:00.000Z",
};
const DETECTADAS = "GET /jornadas/detectadas";
const CENTROS = `GET /jornadas/${DETECTADA.id}/centros`;
const ENVIAR = "POST /solicitudes";
const RUTA = `/horas-extras/solicitar?jornada=${DETECTADA.id}`;

const empleado = (respuestas: object = {}) =>
  simularApi({
    "GET /auth/estado": estado("activo"),
    "GET /yo": exito(PERFIL),
    "GET /solicitudes": exito([]),
    [DETECTADAS]: exito([DETECTADA]),
    [CENTROS]: exito([JARDINES]),
    ...respuestas,
  });
const boton = (name: string) => screen.findByRole("button", { name });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });
const tarjetas = () => screen.findByRole("region", { name: "Horas extra detectadas" });
type Persona = ReturnType<typeof abrir>;
const justificar = async (persona: Persona) => persona.type(await screen.findByLabelText("Justificación"), MOTIVO);
const escribir = async (persona: Persona, campo: string, hora: string) => {
  await persona.clear(screen.getByLabelText(campo));
  await persona.type(screen.getByLabelText(campo), hora);
};

describe("B4: horas extra detectadas en el inicio", () => {
  it("cada jornada tiene su tarjeta, que abre el formulario ya relleno y la envía con sus horas exactas", async () => {
    const api = empleado({ [ENVIAR]: exito(SOLICITUD) });
    const persona = abrir();
    const [tarjeta] = within(await tarjetas()).getAllByRole("listitem");
    expect(tarjeta).toHaveTextContent("lun, 14 dic, 17:00 – 18:05");
    expect(tarjeta).toHaveTextContent("1 h 05 min");
    expect(tarjeta).toHaveTextContent("Parque Central");

    await persona.click(screen.getByRole("link", { name: "Solicitar las del lun, 14 dic, 17:00 – 18:05" }));
    expect(await titulo("Solicitar horas extras")).toBeInTheDocument();
    expect(await screen.findByLabelText("Inicio")).toHaveValue("2026-12-14T17:00");
    expect(screen.getByLabelText("Fin")).toHaveValue("2026-12-14T18:05");
    expect(screen.getByText(/Parque Central/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Lugar")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Centro de costo")).toHaveValue(JARDINES.id));

    await justificar(persona);
    api.responder({ "GET /solicitudes": exito([SOLICITUD]), [DETECTADAS]: exito([]) });
    const antes = api.enviado(DETECTADAS).length;
    await persona.click(await boton("Enviar solicitud"));
    expect(await screen.findByText(/Solicitud enviada/)).toBeInTheDocument();
    // Antes de volver al inicio, para que la tarjeta no llegue a verse.
    expect(api.enviado(DETECTADAS).length).toBeGreaterThan(antes);
    expect(api.enviado(ENVIAR)).toEqual([
      {
        parqueId: CENTRAL.id,
        jornadaId: DETECTADA.id,
        centroCostoId: JARDINES.id,
        inicio: DETECTADA.inicio,
        fin: DETECTADA.fin,
        justificacion: MOTIVO,
      },
    ]);
    await persona.click(screen.getByRole("link", { name: "Inicio" }));
    await screen.findByText("Horas trabajadas");
    await waitFor(() => expect(screen.queryByText("Horas extra detectadas")).not.toBeInTheDocument());
  });

  it("sin horas extra no aparece nada", async () => {
    const api = empleado({ [DETECTADAS]: exito([]) });
    abrir();
    await screen.findByText("Horas trabajadas");
    await waitFor(() => expect(api.enviado(DETECTADAS).length).toBeGreaterThan(0));
    expect(screen.queryByText("Horas extra detectadas")).not.toBeInTheDocument();
  });

  it("si no cargan, el inicio funciona igual y se puede reintentar", async () => {
    const api = empleado({ [DETECTADAS]: fallo("ERROR_INTERNO") });
    const persona = abrir();
    expect(await screen.findByText("Horas trabajadas")).toBeInTheDocument();
    await screen.findByRole("alert");
    api.responder({ [DETECTADAS]: exito([DETECTADA]) });
    await persona.click(await boton("Reintentar"));
    expect(await tarjetas()).toBeInTheDocument();
  });

  it.each(["jornadas", "solicitudes"] as const)("RNF-14: un cambio en sus %s las actualiza sin recargar", async (tema) => {
    const api = empleado({ [DETECTADAS]: exito([]) });
    abrir();
    await screen.findByText("Horas trabajadas");
    api.responder({ [DETECTADAS]: exito([DETECTADA]) });
    canalAbierto().avisar({ tema, propio: true });
    expect(await tarjetas()).toBeInTheDocument();
  });
});

describe("B4: solicitar las horas de una jornada", () => {
  it("si edita el rango vale lo escrito; si repite la hora de un marcaje, vale el marcaje con sus segundos", async () => {
    const api = empleado({ [ENVIAR]: exito(SOLICITUD) });
    const persona = abrir(RUTA);
    await justificar(persona);
    await escribir(persona, "Inicio", "2026-12-14T19:00");
    // A medio corregir no se le riñe: se avisa al enviar.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await escribir(persona, "Inicio", "2026-12-14T17:30");
    await escribir(persona, "Fin", "2026-12-14T17:45");
    await persona.click(await boton("Enviar solicitud"));
    await titulo("Horas extras");
    expect(api.enviado(ENVIAR)).toMatchObject([{ inicio: "2026-12-14T23:30:00.000Z", fin: "2026-12-14T23:45:00.000Z" }]);
  });

  it("RN-25: escribir la hora de entrada es empezar en la entrada, no unos segundos antes", async () => {
    const api = empleado({ [ENVIAR]: exito(SOLICITUD) });
    const persona = abrir(RUTA);
    await justificar(persona);
    await escribir(persona, "Inicio", "2026-12-14T08:00");
    await escribir(persona, "Fin", "2026-12-14T12:00");
    await escribir(persona, "Fin", "2026-12-14T18:05");
    await persona.click(await boton("Enviar solicitud"));
    await titulo("Horas extras");
    expect(api.enviado(ENVIAR)).toMatchObject([{ inicio: DETECTADA.entradaEn, fin: DETECTADA.fin }]);
  });

  it("CA: si el rango se sale de la jornada, lo explica y conserva lo escrito", async () => {
    empleado({ [ENVIAR]: fallo("JORNADA_NO_VALIDA") });
    const persona = abrir(RUTA);
    await justificar(persona);
    await escribir(persona, "Fin", "2026-12-14T19:00");
    await persona.click(await boton("Enviar solicitud"));
    expect(await screen.findByRole("alert")).toHaveTextContent("incluir todo el rango");
    expect(screen.getByLabelText("Fin")).toHaveValue("2026-12-14T19:00");
    expect(screen.getByLabelText("Justificación")).toHaveValue(MOTIVO);
  });

  it("si esa jornada ya no tiene horas por solicitar, lo explica y ofrece solicitarlas a mano", async () => {
    empleado({ [DETECTADAS]: exito([]), "GET /parques": exito([]) });
    const persona = abrir(RUTA);
    expect(await screen.findByText(/ya no tiene horas extra por solicitar/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enviar solicitud" })).not.toBeInTheDocument();
    await persona.click(screen.getByRole("link", { name: "Solicitar otras horas" }));
    expect(await screen.findByText(/No tienes ningún lugar disponible/)).toBeInTheDocument();
  });

  it("si la jornada vuelve a tener horas por solicitar con la pantalla abierta, aparece el formulario", async () => {
    const api = empleado({ [DETECTADAS]: exito([]) });
    abrir(RUTA);
    await screen.findByText(/ya no tiene horas extra por solicitar/);
    api.responder({ [DETECTADAS]: exito([DETECTADA]) });
    canalAbierto().avisar({ tema: "solicitudes", propio: true });
    expect(await screen.findByLabelText("Inicio")).toHaveValue("2026-12-14T17:00");
  });

  it("si olvidó marcar la salida y pasan de 24 horas, avisa al abrirlo de que hay que corregir el rango", async () => {
    const olvidada = { ...DETECTADA, salidaEn: "2026-12-16T16:00:00.000Z", fin: "2026-12-16T16:00:00.000Z" };
    const api = empleado({ [DETECTADAS]: exito([olvidada]), [ENVIAR]: exito(SOLICITUD) });
    const persona = abrir(RUTA);
    expect(await screen.findByRole("alert")).toHaveTextContent("no puede pasar de 24 horas");
    await justificar(persona);
    await persona.click(await boton("Enviar solicitud"));
    expect(api.enviado(ENVIAR)).toEqual([]);
    await escribir(persona, "Fin", "2026-12-14T18:00");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await persona.click(await boton("Enviar solicitud"));
    await titulo("Horas extras");
    expect(api.enviado(ENVIAR)).toMatchObject([{ inicio: DETECTADA.inicio, fin: "2026-12-15T00:00:00.000Z" }]);
  });

  it("si ya pidió una parte, lo que se propone se envía tal cual", async () => {
    const tramo = { inicio: "2026-12-14T23:10:12.000Z", fin: "2026-12-14T23:30:15.000Z" };
    const api = empleado({ [DETECTADAS]: exito([{ ...DETECTADA, ...tramo }]), [ENVIAR]: exito(SOLICITUD) });
    const persona = abrir(RUTA);
    await justificar(persona);
    await persona.click(await boton("Enviar solicitud"));
    await titulo("Horas extras");
    expect(api.enviado(ENVIAR)).toMatchObject([tramo]);
  });

  it("si ya pidió una parte, escribir la hora de salida es terminar en la salida", async () => {
    const api = empleado({ [DETECTADAS]: exito([{ ...DETECTADA, fin: "2026-12-14T23:30:00.000Z" }]), [ENVIAR]: exito(SOLICITUD) });
    const persona = abrir(RUTA);
    await justificar(persona);
    expect(screen.getByLabelText("Fin")).toHaveValue("2026-12-14T17:30");
    expect(screen.getByText(/Tu jornada: lun, 14 dic, 08:00 – 18:05/)).toBeInTheDocument();
    await escribir(persona, "Fin", "2026-12-14T18:05");
    await persona.click(await boton("Enviar solicitud"));
    await titulo("Horas extras");
    expect(api.enviado(ENVIAR)).toMatchObject([{ fin: DETECTADA.salidaEn }]);
  });

  it("si el aviso de la solicitud llega antes que la respuesta, no pierde el formulario", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    const enVuelo = new Promise((resolver) => {
      responder = resolver;
    });
    const api = empleado({ [ENVIAR]: enVuelo });
    const persona = abrir(RUTA);
    await justificar(persona);
    await persona.click(await boton("Enviar solicitud"));
    const antes = api.enviado(DETECTADAS).length;
    api.responder({ [DETECTADAS]: exito([]), "GET /solicitudes": exito([SOLICITUD]) });
    canalAbierto().avisar({ tema: "solicitudes", propio: true });
    await waitFor(() => expect(api.enviado(DETECTADAS).length).toBeGreaterThan(antes));
    await act(() => new Promise((seguir) => setTimeout(seguir, 50)));
    expect(screen.getByLabelText("Justificación")).toHaveValue(MOTIVO);
    await act(async () => responder(exito(SOLICITUD)));
    expect(await screen.findByText(/Solicitud enviada/)).toBeInTheDocument();
  });

  it("si la zona de la empresa cambia con el formulario abierto, se envían las mismas horas", async () => {
    const api = empleado({ [ENVIAR]: exito(SOLICITUD) });
    const persona = abrir(RUTA);
    await justificar(persona);
    await escribir(persona, "Inicio", "2026-12-14T17:30");
    api.responder({ "GET /yo": exito({ ...PERFIL, empresa: { ...PERFIL.empresa, zonaHoraria: "America/Bogota" } }) });
    const antes = api.enviado("GET /yo").length;
    canalAbierto().avisar({ tema: "empresa", propio: false });
    await waitFor(() => expect(api.enviado("GET /yo").length).toBeGreaterThan(antes));
    await act(() => new Promise((seguir) => setTimeout(seguir, 50)));
    await persona.click(await boton("Enviar solicitud"));
    await titulo("Horas extras");
    expect(api.enviado(ENVIAR)).toMatchObject([{ inicio: "2026-12-14T23:30:00.000Z", fin: DETECTADA.fin }]);
  });

  it("RN-23: con varios centros habilitados en el lugar, hay que elegir uno", async () => {
    const api = empleado({ [CENTROS]: exito([JARDINES, EVENTOS]), [ENVIAR]: exito(SOLICITUD) });
    const persona = abrir(RUTA);
    await justificar(persona);
    await screen.findByRole("option", { name: "Eventos (CC-2)" });
    await persona.click(await boton("Enviar solicitud"));
    expect(api.enviado(ENVIAR)).toEqual([]);
    await persona.selectOptions(screen.getByLabelText("Centro de costo"), EVENTOS.id);
    await persona.click(await boton("Enviar solicitud"));
    await waitFor(() => expect(api.enviado(ENVIAR)).toMatchObject([{ centroCostoId: EVENTOS.id }]));
  });
});
