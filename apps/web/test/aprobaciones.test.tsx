import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, sesionDe, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f3a${String(n).padStart(2, "0")}`;
const JORNADA = {
  id: id(30),
  parque: { id: id(1), nombre: "Parque Central" },
  entradaEn: "2026-12-14T14:00:00.000Z",
  entradaDentro: false,
  salidaEn: "2026-12-15T02:30:00.000Z",
  salidaDentro: true,
};
const DE_LUIS = {
  id: id(20),
  empleado: { id: id(40), nombre: "Luis Paz" },
  inicio: "2026-12-15T00:00:00.000Z",
  fin: "2026-12-15T02:30:00.000Z",
  parque: { id: id(1), nombre: "Parque Central" },
  centro: { id: id(11), codigo: "CC-1", nombre: "Jardines" },
  justificacion: "Cierre del evento del sábado",
  creadaEn: "2026-12-15T03:00:00.000Z",
  jornada: JORNADA,
};
const DE_EVA = { ...DE_LUIS, id: id(21), empleado: { id: id(41), nombre: "Eva Ruiz" }, jornada: null };
const ALTA = { id: id(50), email: "ana@ejemplo.test", nombre: "Ana", puesto: "Jardinera", creadaEn: DE_LUIS.creadaEn };

const admin = (respuestas: object = {}) =>
  simularApi({
    "GET /auth/estado": exito({ estado: "activo", rol: "admin" }),
    "GET /yo": exito({ ...PERFIL, rol: "admin" }),
    "GET /solicitudes/pendientes": exito([DE_LUIS, DE_EVA]),
    ...respuestas,
  });
const RUTA = "/equipo/horas-extras";
const CUANDO = "lun, 14 dic, 18:00 – 20:30";
const boton = (name: string) => screen.findByRole("button", { name });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });

describe("D: sección del equipo", () => {
  it("el menú dice cuántas cosas esperan, y la sección las reparte", async () => {
    admin({ "GET /altas": exito([ALTA]) });
    const persona = abrir();
    await persona.click(await screen.findByRole("link", { name: "Equipo 3 pendientes" }));
    expect(await titulo("Equipo")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Aprobar horas extras 2 pendientes" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Altas 1 pendiente" })).toBeInTheDocument();
    await persona.click(screen.getByRole("link", { name: "Invitar" }));
    expect(await titulo("Invitar")).toBeInTheDocument();
  });

  it("un empleado ni la ve ni pide las bandejas", async () => {
    const api = simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
    abrir(RUTA);
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Equipo/ })).not.toBeInTheDocument();
    expect([api.enviado("GET /solicitudes/pendientes"), api.enviado("GET /altas")]).toEqual([[], []]);
  });

  it("RNF-14: una solicitud nueva se nota desde cualquier pantalla", async () => {
    const api = admin({ "GET /solicitudes/pendientes": exito([]) });
    abrir("/perfil");
    expect(await screen.findByRole("link", { name: "Equipo" })).toBeInTheDocument();
    api.responder({ "GET /solicitudes/pendientes": exito([DE_LUIS]) });
    canalAbierto().avisar({ tema: "solicitudes", propio: false });
    expect(await screen.findByRole("link", { name: "Equipo 1 pendiente" })).toBeInTheDocument();
  });
});

describe("C1: aprobar horas extras", () => {
  it("muestra quién, cuándo, dónde, por qué y la jornada que la respalda", async () => {
    admin();
    abrir(RUTA);
    const [deLuis, deEva] = within(await screen.findByRole("list", { name: "Pendientes" })).getAllByRole("listitem");
    expect(deLuis).toHaveTextContent("Luis Paz");
    expect(deLuis).toHaveTextContent(CUANDO);
    expect(deLuis).toHaveTextContent("2 h 30 min");
    expect(deLuis).toHaveTextContent("Parque Central");
    expect(deLuis).toHaveTextContent("Jardines (CC-1)");
    expect(deLuis).toHaveTextContent("Cierre del evento del sábado");
    expect(deLuis).toHaveTextContent("lun, 14 dic, 08:00 – 20:30");
    expect(deLuis).toHaveTextContent("Entrada fuera del parque");
    expect(deEva).toHaveTextContent("Sin jornada que la respalde");
  });

  it("aprueba con un comentario opcional y la quita de la bandeja", async () => {
    const APROBAR = `POST /solicitudes/${DE_LUIS.id}/aprobar`;
    const api = admin({ [APROBAR]: exito({ aprobada: true }) });
    const persona = abrir(RUTA);
    await persona.click(await boton(`Aprobar la de Luis Paz, ${CUANDO}`));
    expect(await titulo("Aprobar horas extras")).toBeInTheDocument();
    expect(screen.getByText("Cierre del evento del sábado")).toBeInTheDocument();
    await persona.type(screen.getByLabelText("Comentario (opcional)"), "Gracias");
    api.responder({ "GET /solicitudes/pendientes": exito([DE_EVA]) });
    await persona.click(await boton("Aprobar"));
    expect(await screen.findByText("Aprobaste las horas extras de Luis Paz.")).toBeInTheDocument();
    expect(screen.queryByText("Luis Paz")).not.toBeInTheDocument();
    expect(api.enviado(APROBAR)).toEqual([{ comentario: "Gracias" }]);
  });

  it("rechaza sin comentario", async () => {
    const RECHAZAR = `POST /solicitudes/${DE_EVA.id}/rechazar`;
    const api = admin({ [RECHAZAR]: exito({ rechazada: true }) });
    const persona = abrir(RUTA);
    await persona.click(await boton(`Rechazar la de Eva Ruiz, ${CUANDO}`));
    expect(await titulo("Rechazar horas extras")).toBeInTheDocument();
    api.responder({ "GET /solicitudes/pendientes": exito([DE_LUIS]) });
    await persona.click(await boton("Rechazar"));
    expect(await screen.findByText("Rechazaste las horas extras de Eva Ruiz.")).toBeInTheDocument();
    expect(api.enviado(RECHAZAR)).toEqual([{ comentario: "" }]);
  });

  it("CA: si la cancelan mientras la mira, lo explica y desaparece de la bandeja", async () => {
    const api = admin({ [`POST /solicitudes/${DE_LUIS.id}/aprobar`]: fallo("SOLICITUD_NO_PENDIENTE") });
    const persona = abrir(RUTA);
    await persona.click(await boton(`Aprobar la de Luis Paz, ${CUANDO}`));
    api.responder({ "GET /solicitudes/pendientes": exito([]) });
    canalAbierto().avisar({ tema: "solicitudes", propio: false });
    // El aviso vacía la bandeja (se ve en el menú) sin cerrarle lo que está mirando.
    expect(await screen.findByRole("link", { name: "Equipo" })).toBeInTheDocument();
    await persona.click(await boton("Aprobar"));
    expect(await screen.findByRole("alert")).toHaveTextContent("ya no está pendiente");
    await persona.click(await boton("Volver"));
    expect(await screen.findByText(/No hay solicitudes pendientes/)).toBeInTheDocument();
  });

  it("una respuesta tardía no cierra la solicitud que se abrió después", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    const enVuelo = new Promise((resolver) => {
      responder = resolver;
    });
    admin({ [`POST /solicitudes/${DE_LUIS.id}/aprobar`]: enVuelo });
    const persona = abrir(RUTA);
    await persona.click(await boton(`Aprobar la de Luis Paz, ${CUANDO}`));
    await persona.click(await boton("Aprobar"));
    await persona.click(await boton("Volver"));
    await persona.click(await boton(`Rechazar la de Eva Ruiz, ${CUANDO}`));
    await persona.type(screen.getByLabelText("Comentario (opcional)"), "A medias");
    await act(async () => responder(exito({ aprobada: true })));
    await act(() => new Promise((seguir) => setTimeout(seguir, 50)));
    expect(screen.getByLabelText("Comentario (opcional)")).toHaveValue("A medias");
  });
});

describe("RN-28: el único administrador principal", () => {
  const solo = () => admin({ "GET /yo": exito({ ...PERFIL, rol: "admin", tieneRevisor: false }), "GET /solicitudes": exito([]) });

  it("se lo avisa al abrir la app, con el camino para invitar a otro", async () => {
    solo();
    const persona = abrir();
    expect(await screen.findByText(/nadie puede revisar tus horas extras/i)).toBeInTheDocument();
    await persona.click(screen.getByRole("link", { name: "Invitar a otro administrador" }));
    expect(await titulo("Invitar")).toBeInTheDocument();
  });

  it("a un super admin le dice que invite a otro super administrador", async () => {
    admin({ ...sesionDe("superadmin"), "GET /yo": exito({ ...PERFIL, rol: "superadmin", tieneRevisor: false }) });
    abrir();
    expect(await screen.findByText(/nadie puede revisar tus horas extras/i)).toHaveTextContent("Invita a otro super administrador");
    expect(screen.getByRole("link", { name: "Invitar a otro super administrador" })).toBeInTheDocument();
  });

  it("también en sus horas extras, y sin impedirle solicitarlas", async () => {
    solo();
    abrir("/horas-extras");
    expect(await screen.findByText(/nadie puede revisar tus horas extras/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Solicitar horas extras" })).toBeInTheDocument();
  });

  it("con otro admin por encima o a su lado, no aparece", async () => {
    admin();
    abrir();
    await waitFor(() => expect(screen.getByText(/Hola/)).toBeInTheDocument());
    expect(screen.queryByText(/nadie puede revisar/i)).not.toBeInTheDocument();
  });
});
