import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f2a${String(n).padStart(2, "0")}`;
const CENTRAL = { id: id(1), nombre: "Parque Central", latitud: 14.6, longitud: -90.5, radioMetros: 100 };
const DEL_NORTE = { ...CENTRAL, id: id(2), nombre: "Parque Norte" };
const JARDINES = { id: id(11), codigo: "CC-1", nombre: "Jardines" };
const EVENTOS = { id: id(12), codigo: "CC-2", nombre: "Eventos" };
const MOTIVO = "Cierre del evento del sábado";
const solicitud = (cambios: object = {}) => ({
  id: id(20),
  inicio: "2026-12-15T00:00:00.000Z",
  fin: "2026-12-15T02:30:00.000Z",
  parque: { id: CENTRAL.id, nombre: CENTRAL.nombre },
  centro: JARDINES,
  jornadaId: null,
  justificacion: MOTIVO,
  estado: "pendiente",
  comentario: null,
  creadaEn: "2026-12-15T03:00:00.000Z",
  ...cambios,
});
const empleado = (respuestas: object = {}) =>
  simularApi({
    "GET /auth/estado": estado("activo"),
    "GET /yo": exito(PERFIL),
    "GET /parques": exito([CENTRAL, DEL_NORTE]),
    "GET /solicitudes": exito([]),
    [`GET /parques/${CENTRAL.id}/centros`]: exito([JARDINES, EVENTOS]),
    [`GET /parques/${DEL_NORTE.id}/centros`]: exito([EVENTOS]),
    ...respuestas,
  });
const boton = (name: string) => screen.findByRole("button", { name });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });
type Persona = ReturnType<typeof abrir>;

describe("B5: mis solicitudes", () => {
  it("se llega desde el menú y muestra estado, rango, lugar, centro y comentario, en la zona de la empresa", async () => {
    empleado({
      "GET /solicitudes": exito([
        solicitud(),
        solicitud({
          id: id(21),
          estado: "rechazada",
          comentario: "No estaba autorizado",
          inicio: "2026-12-15T04:00:00.000Z",
          fin: "2026-12-15T08:00:00.000Z",
        }),
      ]),
    });
    const persona = abrir();
    await persona.click(await screen.findByRole("link", { name: "Extras" }));
    expect(await titulo("Horas extras")).toBeInTheDocument();
    const [pendiente, rechazada] = within(await screen.findByRole("list", { name: "Mis solicitudes" })).getAllByRole("listitem");
    expect(pendiente).toHaveTextContent("Pendiente");
    expect(pendiente).toHaveTextContent("lun, 14 dic, 18:00 – 20:30");
    expect(pendiente).toHaveTextContent("2 h 30 min");
    expect(pendiente).toHaveTextContent("Parque Central");
    expect(pendiente).toHaveTextContent("Jardines (CC-1)");
    expect(pendiente).toHaveTextContent(MOTIVO);
    expect(rechazada).toHaveTextContent("Rechazada");
    expect(rechazada).toHaveTextContent("lun, 14 dic, 22:00 – mar, 15 dic, 02:00");
    expect(rechazada).toHaveTextContent("No estaba autorizado");
  });

  it("RN-27: cancelar pide confirmación y solo se ofrece en las pendientes", async () => {
    const CANCELAR = `POST /solicitudes/${id(20)}/cancelar`;
    const api = empleado({
      "GET /solicitudes": exito([solicitud(), solicitud({ id: id(21), estado: "aprobada" })]),
      [CANCELAR]: exito({ cancelada: true }),
    });
    const persona = abrir("/horas-extras");
    await persona.click(await boton("Cancelar la del lun, 14 dic, 18:00 – 20:30"));
    expect(api.enviado(CANCELAR)).toEqual([]);
    api.responder({ "GET /solicitudes": exito([solicitud({ estado: "cancelada" })]) });
    await persona.click(await boton("¿Seguro? Toca para cancelar la del lun, 14 dic, 18:00 – 20:30"));
    expect(await screen.findByText("Cancelada")).toBeInTheDocument();
    expect(api.enviado(CANCELAR)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Cancelar/ })).not.toBeInTheDocument();
  });

  it("si la revisaron justo antes de cancelarla, lo explica y enseña el resultado", async () => {
    const api = empleado({
      "GET /solicitudes": exito([solicitud()]),
      [`POST /solicitudes/${id(20)}/cancelar`]: fallo("SOLICITUD_NO_PENDIENTE"),
    });
    const persona = abrir("/horas-extras");
    await persona.click(await screen.findByRole("button", { name: /^Cancelar/ }));
    api.responder({ "GET /solicitudes": exito([solicitud({ estado: "aprobada" })]) });
    await persona.click(await screen.findByRole("button", { name: /Toca para cancelar/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ya no está pendiente");
    expect(await screen.findByText("Aprobada")).toBeInTheDocument();
  });

  it("CA: el resultado que pone el admin aparece sin recargar", async () => {
    const api = empleado({ "GET /solicitudes": exito([solicitud()]) });
    abrir("/horas-extras");
    await screen.findByText("Pendiente");
    api.responder({ "GET /solicitudes": exito([solicitud({ estado: "aprobada", comentario: "Gracias por quedarte" })]) });
    canalAbierto().avisar({ tema: "solicitudes", propio: true });
    expect(await screen.findByText("Aprobada")).toBeInTheDocument();
    expect(screen.getByText(/Gracias por quedarte/)).toBeInTheDocument();
  });

  it("sin solicitudes lo dice, y si no carga se puede reintentar", async () => {
    const api = empleado({ "GET /solicitudes": fallo("ERROR_INTERNO") });
    const persona = abrir("/horas-extras");
    await screen.findByRole("alert");
    api.responder({ "GET /solicitudes": exito([]) });
    await persona.click(await boton("Reintentar"));
    expect(await screen.findByText(/Aquí aparecerán/)).toBeInTheDocument();
  });

  it("RN-28: si nadie puede revisarlas, lo avisa", async () => {
    empleado({ "GET /yo": exito({ ...PERFIL, tieneRevisor: false }) });
    abrir("/horas-extras");
    expect(await screen.findByText(/ningún administrador/)).toBeInTheDocument();
  });
});

describe("B3: solicitar horas extras", () => {
  const RUTA = "/horas-extras/solicitar";
  const ENVIAR = "POST /solicitudes";

  async function rellenar(persona: Persona) {
    await persona.selectOptions(await screen.findByLabelText("Lugar"), CENTRAL.id);
    await screen.findByRole("option", { name: /Eventos/ });
    await persona.selectOptions(screen.getByLabelText("Centro de costo"), EVENTOS.id);
    await persona.type(screen.getByLabelText("Inicio"), "2026-12-14T18:00");
    await persona.type(screen.getByLabelText("Fin"), "2026-12-14T20:30");
    await persona.type(screen.getByLabelText("Justificación"), MOTIVO);
  }

  it("RN-33: envía el rango escrito en la hora de la empresa y vuelve a la lista con la solicitud pendiente", async () => {
    const api = empleado({ [ENVIAR]: exito(solicitud({ centro: EVENTOS })) });
    const persona = abrir("/horas-extras");
    await persona.click(await screen.findByRole("link", { name: "Solicitar horas extras" }));
    expect(await titulo("Solicitar horas extras")).toBeInTheDocument();
    await rellenar(persona);
    expect(screen.getByText(/2 h 30 min/)).toBeInTheDocument();
    api.responder({ "GET /solicitudes": exito([solicitud({ centro: EVENTOS })]) });
    await persona.click(await boton("Enviar solicitud"));
    expect(await titulo("Horas extras")).toBeInTheDocument();
    expect(await screen.findByText(/Solicitud enviada/)).toBeInTheDocument();
    expect(screen.getByText("Pendiente")).toBeInTheDocument();
    expect(api.enviado(ENVIAR)).toEqual([
      {
        parqueId: CENTRAL.id,
        centroCostoId: EVENTOS.id,
        inicio: "2026-12-15T00:00:00.000Z",
        fin: "2026-12-15T02:30:00.000Z",
        justificacion: MOTIVO,
      },
    ]);
  });

  it("C7: si la zona de la empresa cambia mientras se escribe, vale la hora escrita, en la zona nueva", async () => {
    const api = empleado({ [ENVIAR]: exito(solicitud()) });
    const persona = abrir(RUTA);
    await rellenar(persona);
    api.responder({ "GET /yo": exito({ ...PERFIL, empresa: { ...PERFIL.empresa, zonaHoraria: "America/Bogota" } }) });
    const antes = api.enviado("GET /yo").length;
    canalAbierto().avisar({ tema: "empresa", propio: false });
    await waitFor(() => expect(api.enviado("GET /yo").length).toBeGreaterThan(antes));
    await persona.click(await boton("Enviar solicitud"));
    await titulo("Horas extras");
    // Las 18:00 de Bogotá (UTC-5), que es lo que verá en su lista.
    expect(api.enviado(ENVIAR)).toMatchObject([{ inicio: "2026-12-14T23:00:00.000Z", fin: "2026-12-15T01:30:00.000Z" }]);
  });

  it("RN-23: primero el lugar; al cambiarlo se ofrecen sus centros, y si solo hay uno queda elegido", async () => {
    empleado();
    const persona = abrir(RUTA);
    const centro = await screen.findByLabelText("Centro de costo");
    expect(centro).toBeDisabled();
    await persona.selectOptions(screen.getByLabelText("Lugar"), CENTRAL.id);
    await screen.findByRole("option", { name: "Jardines (CC-1)" });
    expect(centro).toHaveValue("");
    await persona.selectOptions(centro, JARDINES.id);
    await persona.selectOptions(screen.getByLabelText("Lugar"), DEL_NORTE.id);
    await waitFor(() => expect(centro).toHaveValue(EVENTOS.id));
    expect(screen.queryByRole("option", { name: "Jardines (CC-1)" })).not.toBeInTheDocument();
  });

  it("con un solo lugar, ya está elegido; sin ninguno, lo explica", async () => {
    empleado({ "GET /parques": exito([DEL_NORTE]) });
    abrir(RUTA);
    await waitFor(() => expect(screen.getByLabelText("Centro de costo")).toHaveValue(EVENTOS.id));
  });

  it("sin ningún lugar disponible, lo explica", async () => {
    empleado({ "GET /parques": exito([]) });
    abrir(RUTA);
    expect(await screen.findByText(/No tienes ningún lugar disponible/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enviar solicitud" })).not.toBeInTheDocument();
  });

  it.each([
    ["al revés", "2026-12-14T17:00"],
    ["de más de 24 horas", "2026-12-15T18:01"],
  ])("CA: un rango %s no se envía y se explica", async (_caso, fin) => {
    const api = empleado();
    const persona = abrir(RUTA);
    await rellenar(persona);
    await persona.clear(screen.getByLabelText("Fin"));
    await persona.type(screen.getByLabelText("Fin"), fin);
    await persona.click(await boton("Enviar solicitud"));
    expect(await screen.findByRole("alert")).toHaveTextContent("no puede pasar de 24 horas");
    expect(api.enviado(ENVIAR)).toEqual([]);
  });

  it("un año de más de cuatro cifras, que el navegador admite, no se envía", async () => {
    const api = empleado({ [ENVIAR]: exito(solicitud()) });
    const persona = abrir(RUTA);
    await rellenar(persona);
    for (const campo of ["Inicio", "Fin"]) {
      expect(screen.getByLabelText(campo)).toHaveAttribute("max", "9999-12-31T23:59");
      expect(screen.getByLabelText(campo)).toHaveAccessibleDescription("En la hora de tu empresa.");
    }
    fireEvent.change(screen.getByLabelText("Fin"), { target: { value: "20261-12-14T20:30" } });
    await persona.click(await boton("Enviar solicitud"));
    expect(api.enviado(ENVIAR)).toEqual([]);
  });

  it("una justificación de menos de 10 caracteres, sin contar los espacios, no se envía", async () => {
    const api = empleado({ [ENVIAR]: exito(solicitud()) });
    const persona = abrir(RUTA);
    await rellenar(persona);
    await persona.clear(screen.getByLabelText("Justificación"));
    await persona.type(screen.getByLabelText("Justificación"), "  Evento      ");
    await persona.click(await boton("Enviar solicitud"));
    expect(api.enviado(ENVIAR)).toEqual([]);
    await persona.type(screen.getByLabelText("Justificación"), "del sábado");
    await persona.click(await boton("Enviar solicitud"));
    await waitFor(() => expect(api.enviado(ENVIAR)).toHaveLength(1));
  });

  it("CA / RN-24: si se solapa con otra, lo explica y conserva lo escrito", async () => {
    empleado({ [ENVIAR]: fallo("SOLICITUD_SOLAPADA") });
    const persona = abrir(RUTA);
    await rellenar(persona);
    await persona.click(await boton("Enviar solicitud"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya tienes otra solicitud pendiente o aprobada");
    expect(screen.getByLabelText("Justificación")).toHaveValue(MOTIVO);
    expect(screen.getByLabelText("Centro de costo")).toHaveValue(EVENTOS.id);
  });

  it("una respuesta tardía no saca a la persona de la pantalla a la que se fue", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    const enVuelo = new Promise((resolver) => {
      responder = resolver;
    });
    const api = empleado({ [ENVIAR]: enVuelo });
    const persona = abrir(RUTA);
    await rellenar(persona);
    await persona.click(await boton("Enviar solicitud"));
    await persona.click(screen.getByRole("link", { name: "Perfil" }));
    expect(await titulo("Perfil")).toBeInTheDocument();
    api.responder({ "GET /solicitudes": exito([solicitud()]) });
    await act(async () => responder(exito(solicitud())));
    await act(() => new Promise((seguir) => setTimeout(seguir, 50)));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Perfil");
  });

  it("si los centros del lugar no cargan, se puede reintentar", async () => {
    const CENTROS = `GET /parques/${DEL_NORTE.id}/centros`;
    const api = empleado({ "GET /parques": exito([DEL_NORTE]), [CENTROS]: fallo("ERROR_INTERNO") });
    const persona = abrir(RUTA);
    await screen.findByRole("alert");
    api.responder({ [CENTROS]: exito([EVENTOS]) });
    await persona.click(await boton("Reintentar"));
    await waitFor(() => expect(screen.getByLabelText("Centro de costo")).toHaveValue(EVENTOS.id));
  });
});
