import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { abrir, estado, exito, fallo, PERFIL, sesionDe, simularApi } from "./apoyo.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f1b${String(n).padStart(2, "0")}`;
const RAIZ = { id: id(1), codigo: "CC-1", nombre: "Dirección", padreId: null };
const NORTE = { id: id(2), codigo: "CC-2", nombre: "Norte", padreId: RAIZ.id };
const ANA = { id: id(10), email: "ana@ejemplo.test", nombre: "Ana López", puesto: "Jardinera", creadaEn: "2026-12-17T15:00:00.000Z" };
const LUIS = { ...ANA, id: id(11), email: "luis@ejemplo.test", nombre: "Luis Paz" };
const INVITACION = {
  id: id(20),
  email: "eva@ejemplo.test",
  nombre: "Eva Ruiz",
  rol: "admin",
  centroCostoId: NORTE.id,
  expiraEn: "2026-12-20T15:00:00.000Z",
  caducada: false,
};

const admin = (respuestas: object = {}) =>
  simularApi({
    ...sesionDe("admin"),
    "GET /altas": exito([ANA, LUIS]),
    "GET /invitaciones": exito([INVITACION]),
    "GET /centros": exito([RAIZ, NORTE]),
    "GET /puestos": exito([{ id: id(30), nombre: "Supervisor" }]),
    ...respuestas,
  });
const boton = (name: string) => screen.findByRole("button", { name });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });
type Persona = ReturnType<typeof abrir>;

describe("D: el menú depende del rol", () => {
  it.each([
    ["/equipo/altas", "GET /altas"],
    ["/equipo/invitaciones", "GET /invitaciones"],
  ])("un empleado no ve %s ni escribiendo la dirección", async (ruta, peticion) => {
    const api = simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
    abrir(ruta);
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(api.enviado(peticion)).toEqual([]);
  });

  it("un admin no ve la configuración de la empresa ni escribiendo la dirección", async () => {
    const api = admin();
    const persona = abrir("/equipo/empresa");
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(api.enviado("GET /empresa")).toEqual([]);
    await persona.click(screen.getByRole("link", { name: /Equipo/ }));
    expect(await titulo("Equipo")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Configuración de la empresa" })).not.toBeInTheDocument();
  });

  it("un super admin tiene las mismas pantallas que un admin", async () => {
    admin(sesionDe("superadmin"));
    const persona = abrir();
    await persona.click(await screen.findByRole("link", { name: /Equipo/ }));
    await persona.click(await screen.findByRole("link", { name: /Altas/ }));
    expect(await boton("Aprobar a Ana López")).toBeInTheDocument();
  });
});

describe("C2: altas pendientes", () => {
  it("aprueba con un centro del subárbol y un puesto opcional", async () => {
    const api = admin({ [`POST /altas/${ANA.id}/aprobar`]: exito({ aprobada: true }) });
    const persona = abrir("/equipo/altas");
    await persona.click(await boton("Aprobar a Ana López"));
    expect(await titulo("Aprobar alta")).toBeInTheDocument();
    expect(screen.getByText("Jardinera")).toBeInTheDocument();

    await screen.findByRole("option", { name: /Norte/ });
    const centro = screen.getByLabelText("Centro de costo");
    expect(within(centro).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Elige un centro",
      "Dirección (CC-1)",
      "\u00a0\u00a0\u00a0Norte (CC-2)",
    ]);
    await persona.click(await boton("Aprobar"));
    expect(api.enviado(`POST /altas/${ANA.id}/aprobar`)).toEqual([]);

    await persona.selectOptions(centro, NORTE.id);
    await persona.selectOptions(await screen.findByLabelText(/Puesto del catálogo/), "Supervisor");
    api.responder({ "GET /altas": exito([LUIS]) });
    await persona.click(await boton("Aprobar"));
    expect(await screen.findByText("Ana López ya puede entrar como empleado.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Aprobar a Ana López" })).not.toBeInTheDocument());
    expect(api.enviado(`POST /altas/${ANA.id}/aprobar`)).toEqual([{ centroCostoId: NORTE.id, puestoId: id(30) }]);
  });

  it("sin puesto del catálogo no lo envía", async () => {
    const api = admin({ [`POST /altas/${ANA.id}/aprobar`]: exito({ aprobada: true }) });
    const persona = abrir("/equipo/altas");
    await persona.click(await boton("Aprobar a Ana López"));
    await screen.findByRole("option", { name: /Dirección/ });
    await persona.selectOptions(screen.getByLabelText("Centro de costo"), RAIZ.id);
    await persona.click(await boton("Aprobar"));
    await titulo("Altas pendientes");
    expect(api.enviado(`POST /altas/${ANA.id}/aprobar`)).toEqual([{ centroCostoId: RAIZ.id }]);
  });

  it("rechaza con un motivo obligatorio", async () => {
    const api = admin({ [`POST /altas/${LUIS.id}/rechazar`]: exito({ rechazada: true }) });
    const persona = abrir("/equipo/altas");
    await persona.click(await boton("Rechazar a Luis Paz"));
    await persona.click(await boton("Rechazar"));
    expect(api.enviado(`POST /altas/${LUIS.id}/rechazar`)).toEqual([]);
    await persona.type(screen.getByLabelText("Motivo"), "No te conocemos");
    await persona.click(await boton("Rechazar"));
    expect(await screen.findByText("Rechazaste la solicitud de Luis Paz.")).toBeInTheDocument();
    expect(api.enviado(`POST /altas/${LUIS.id}/rechazar`)).toEqual([{ motivo: "No te conocemos" }]);
  });

  it("si otro admin la resolvió antes, lo explica sin cerrar la pantalla", async () => {
    const api = admin({ [`POST /altas/${ANA.id}/rechazar`]: fallo("ALTA_NO_PENDIENTE") });
    const persona = abrir("/equipo/altas");
    await persona.click(await boton("Rechazar a Ana López"));
    await persona.type(screen.getByLabelText("Motivo"), "Duplicada");
    api.responder({ "GET /altas": exito([]) });
    await persona.click(await boton("Rechazar"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Esa solicitud ya no está pendiente.");
    await persona.click(await boton("Volver"));
    expect(await screen.findByText(/No hay solicitudes pendientes/)).toBeInTheDocument();
  });

  it("una respuesta tardía no cierra la solicitud que se abrió después", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    const enVuelo = new Promise((resolver) => {
      responder = resolver;
    });
    const api = admin({ [`POST /altas/${ANA.id}/aprobar`]: enVuelo });
    const persona = abrir("/equipo/altas");
    await persona.click(await boton("Aprobar a Ana López"));
    await screen.findByRole("option", { name: /Dirección/ });
    await persona.selectOptions(screen.getByLabelText("Centro de costo"), RAIZ.id);
    await persona.click(await boton("Aprobar"));
    await persona.click(await boton("Volver"));
    await persona.click(await boton("Rechazar a Luis Paz"));
    await persona.type(screen.getByLabelText("Motivo"), "A medias");
    api.responder({ "GET /altas": new Promise(() => undefined) });
    await act(async () => responder(exito({ aprobada: true })));
    await act(() => new Promise((seguir) => setTimeout(seguir, 50)));
    expect(screen.getByLabelText("Motivo")).toHaveValue("A medias");
    // Y la respuesta sí se había procesado: Ana ya no está, sin esperar a que la bandeja se vuelva a cargar.
    await persona.click(await boton("Volver"));
    expect(await boton("Aprobar a Luis Paz")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aprobar a Ana López" })).not.toBeInTheDocument();
  });

  it("no se puede aprobar sin centro aunque los centros no carguen", async () => {
    const api = admin({ "GET /centros": fallo("ERROR_INTERNO") });
    const persona = abrir("/equipo/altas");
    await persona.click(await boton("Aprobar a Ana López"));
    await screen.findByRole("alert");
    await persona.click(await boton("Aprobar"));
    expect(api.enviado(`POST /altas/${ANA.id}/aprobar`)).toEqual([]);
    api.responder({ "GET /centros": exito([RAIZ]) });
    await persona.click(await boton("Reintentar"));
    expect(await screen.findByRole("option", { name: /Dirección/ })).toBeInTheDocument();
  });

  it("un motivo hecho de espacios no se envía", async () => {
    const api = admin({});
    const persona = abrir("/equipo/altas");
    await persona.click(await boton("Rechazar a Ana López"));
    await persona.type(screen.getByLabelText("Motivo"), "   ");
    await persona.click(await boton("Rechazar"));
    expect(api.enviado(`POST /altas/${ANA.id}/rechazar`)).toEqual([]);
  });

  it("RNF-03: si le quitan el rol con la pantalla abierta, sale de ella", async () => {
    const api = admin({ [`POST /altas/${ANA.id}/rechazar`]: fallo("SESION_OBSOLETA") });
    const persona = abrir("/equipo/altas");
    await persona.click(await boton("Rechazar a Ana López"));
    await persona.type(screen.getByLabelText("Motivo"), "Motivo");
    api.responder({ "GET /auth/estado": estado("sin_sesion") });
    await persona.click(await boton("Rechazar"));
    expect(await titulo("Iniciar sesión")).toBeInTheDocument();
  });

  it("si la bandeja no carga, se puede reintentar", async () => {
    const api = admin({ "GET /altas": fallo("ERROR_INTERNO") });
    const persona = abrir("/equipo/altas");
    await screen.findByRole("alert");
    api.responder({ "GET /altas": exito([]) });
    await persona.click(await boton("Reintentar"));
    expect(await screen.findByText(/No hay solicitudes pendientes/)).toBeInTheDocument();
  });
});

describe("C3: invitar", () => {
  async function rellenar(persona: Persona) {
    await persona.type(await screen.findByLabelText("Correo"), "eva@ejemplo.test");
    await persona.type(screen.getByLabelText("Nombre completo"), "Eva Ruiz");
    await persona.click(screen.getByRole("radio", { name: "Administrador" }));
    await screen.findByRole("option", { name: /Norte/ });
    await persona.selectOptions(screen.getByLabelText("Centro de costo"), NORTE.id);
  }
  const DATOS = { email: "eva@ejemplo.test", nombre: "Eva Ruiz", rol: "admin", centroCostoId: NORTE.id };

  it("envía la invitación, la muestra como pendiente y vacía el formulario", async () => {
    const api = admin({ "GET /invitaciones": exito([]), "POST /invitaciones": exito({ id: id(20) }) });
    const persona = abrir("/equipo/invitaciones");
    expect(await screen.findByText("No hay invitaciones pendientes.")).toBeInTheDocument();
    await rellenar(persona);
    expect(screen.getByText(/Gestionará el centro que elijas/)).toBeInTheDocument();
    api.responder({ "GET /invitaciones": exito([INVITACION]) });
    await persona.click(await boton("Enviar invitación"));
    expect(await screen.findByText(/Invitación enviada a eva@ejemplo.test/)).toBeInTheDocument();
    expect(await screen.findByText(/Administrador en Norte/)).toHaveTextContent("Caduca el dom, 20 dic a las 09:00");
    expect(screen.getByLabelText("Correo")).toHaveValue("");
    expect(api.enviado("POST /invitaciones")).toEqual([DATOS]);
  });

  it("un admin no puede ofrecer el rol de super administrador", async () => {
    admin();
    abrir("/equipo/invitaciones");
    const roles = await screen.findAllByRole("radio");
    expect(roles.map((rol) => rol.closest("label")?.textContent?.trim())).toEqual(["Empleado", "Administrador"]);
  });

  it("un super admin invita a otro, y la pantalla dice lo que podrá hacer", async () => {
    const suya = { ...INVITACION, rol: "superadmin" };
    const api = admin({ ...sesionDe("superadmin"), "GET /invitaciones": exito([suya]), "POST /invitaciones": exito({}) });
    const persona = abrir("/equipo/invitaciones");
    await rellenar(persona);
    expect(screen.queryByText(/Gestionará toda la empresa/)).not.toBeInTheDocument();
    await persona.click(screen.getByRole("radio", { name: "Super administrador" }));
    expect(screen.getByText(/Gestionará toda la empresa/)).toBeInTheDocument();
    expect(screen.queryByText(/Gestionará el centro que elijas/)).not.toBeInTheDocument();
    expect(screen.getByText(/Super administrador en Norte/)).toBeInTheDocument();
    await persona.click(await boton("Enviar invitación"));
    await screen.findByText(/Invitación enviada/);
    expect(api.enviado("POST /invitaciones")).toEqual([{ ...DATOS, rol: "superadmin" }]);
  });

  it("si el correo no sale, lo dice y conserva los datos", async () => {
    admin({ "POST /invitaciones": fallo("CORREO_NO_ENVIADO") });
    const persona = abrir("/equipo/invitaciones");
    await rellenar(persona);
    await persona.click(await boton("Enviar invitación"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo enviar el correo");
    expect(screen.getByLabelText("Correo")).toHaveValue("eva@ejemplo.test");
    expect(screen.getByLabelText("Centro de costo")).toHaveValue(NORTE.id);
  });

  it("reenviar una caducada rellena el formulario y espera a que se envíe", async () => {
    vi.stubGlobal("scrollTo", vi.fn());
    const api = admin({ "GET /invitaciones": exito([{ ...INVITACION, caducada: true }]), "POST /invitaciones": exito({}) });
    const persona = abrir("/equipo/invitaciones");
    expect(await screen.findByText("Caducada")).toBeInTheDocument();
    await screen.findByRole("option", { name: /Norte/ });
    await persona.click(await boton("Reenviar a Eva Ruiz"));
    expect(api.enviado("POST /invitaciones")).toEqual([]);
    await persona.click(await boton("Enviar invitación"));
    await screen.findByText(/Invitación enviada/);
    expect(api.enviado("POST /invitaciones")).toEqual([DATOS]);
  });

  it("reenviar no pisa una invitación a medias sin confirmarlo", async () => {
    admin();
    const persona = abrir("/equipo/invitaciones");
    await persona.type(await screen.findByLabelText("Correo"), "nuevo@ejemplo.test");
    await persona.click(await boton("Reenviar a Eva Ruiz"));
    expect(screen.getByLabelText("Correo")).toHaveValue("nuevo@ejemplo.test");
    await persona.click(await boton("¿Reemplazar lo escrito? Toca para reenviar a Eva Ruiz"));
    expect(screen.getByLabelText("Correo")).toHaveValue("eva@ejemplo.test");
  });

  it("si se corta la red al anular, lo dice y vuelve a pedir confirmación", async () => {
    admin({ [`DELETE /invitaciones/${INVITACION.id}`]: new Error("sin red") });
    const persona = abrir("/equipo/invitaciones");
    await persona.click(await boton("Anular la de Eva Ruiz"));
    await persona.click(await boton("¿Seguro? Toca para anular la de Eva Ruiz"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(await boton("Anular la de Eva Ruiz")).toBeInTheDocument();
  });

  it("anular pide una segunda confirmación", async () => {
    const api = admin({ [`DELETE /invitaciones/${INVITACION.id}`]: exito({ anulada: true }) });
    const persona = abrir("/equipo/invitaciones");
    await persona.click(await boton("Anular la de Eva Ruiz"));
    expect(api.enviado(`DELETE /invitaciones/${INVITACION.id}`)).toEqual([]);
    api.responder({ "GET /invitaciones": exito([]) });
    await persona.click(await boton("¿Seguro? Toca para anular la de Eva Ruiz"));
    expect(await screen.findByText("No hay invitaciones pendientes.")).toBeInTheDocument();
    expect(api.enviado(`DELETE /invitaciones/${INVITACION.id}`)).toHaveLength(1);
  });

  it("si ya la aceptaron, anular lo explica", async () => {
    admin({ [`DELETE /invitaciones/${INVITACION.id}`]: fallo("NO_ENCONTRADO") });
    const persona = abrir("/equipo/invitaciones");
    await persona.click(await boton("Anular la de Eva Ruiz"));
    await persona.click(await boton("¿Seguro? Toca para anular la de Eva Ruiz"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Esa invitación ya no está pendiente");
  });
});
