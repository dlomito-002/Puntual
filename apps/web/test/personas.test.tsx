import { screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { abrir, exito, fallo, PERFIL, sesionDe, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f6c${String(n).padStart(2, "0")}`;
const DIRECCION = { id: id(10), codigo: "CC-0", nombre: "Dirección", padreId: null };
const NORTE = { id: id(11), codigo: "CC-1", nombre: "Norte", padreId: DIRECCION.id };
const deCentro = ({ id, codigo, nombre }: typeof NORTE | typeof DIRECCION) => ({ id, codigo, nombre });
const ANA = {
  id: id(1),
  nombre: "Ana López",
  email: "ana@ejemplo.test",
  rol: "empleado",
  centro: deCentro(NORTE),
  activo: true,
  jornadaAbierta: false,
};
const JOSE = { ...ANA, id: id(2), nombre: "José Núñez", email: "jn@ejemplo.test", rol: "admin" };
const EVA = { ...ANA, id: id(3), nombre: "Eva Ruiz", email: "eva@ejemplo.test", activo: false };
const YO = { ...ANA, id: PERFIL.id, nombre: "Mi Nombre", email: PERFIL.email, rol: "superadmin" };
const RUTA = "/equipo/personas";
const DE_ANA = `PATCH /personas/${ANA.id}`;

const superadmin = (respuestas: object = {}) =>
  simularApi({
    ...sesionDe("superadmin"),
    "GET /personas": exito([ANA, EVA, JOSE, YO]),
    "GET /centros": exito([DIRECCION, NORTE]),
    ...respuestas,
  });
const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });
const elegir = async (persona: UserEvent, nombre = ANA.nombre) => {
  await persona.click(await screen.findByRole("button", { name: new RegExp(nombre) }));
  await titulo(nombre);
  await screen.findByRole("option", { name: /Norte/ });
};
const rol = (name: string) => screen.getByRole("radio", { name });
const centro = () => screen.getByLabelText("Centro de costo");
const boton = (name: string) => screen.getByRole("button", { name });

describe("C9: personas de la empresa", () => {
  it("desde Equipo se llega a la lista, con los que están de baja aparte y sin el propio super admin", async () => {
    superadmin();
    const persona = abrir("/equipo");
    await persona.click(await screen.findByRole("link", { name: "Personas" }));
    expect(await titulo("Personas")).toBeInTheDocument();
    const activas = within(await screen.findByRole("list", { name: "Activas" })).getAllByRole("listitem");
    expect(activas.map((fila) => fila.textContent)).toEqual([
      "Ana LópezNorte (CC-1)Empleado",
      "José NúñezNorte (CC-1)Administrador",
    ]);
    const deBaja = within(screen.getByRole("list", { name: "De baja" })).getAllByRole("listitem");
    expect(deBaja.map((fila) => fila.textContent)).toEqual(["Eva RuizNorte (CC-1)Empleado"]);
    expect(screen.queryByText(/Mi Nombre/)).not.toBeInTheDocument();
    expect(screen.getByText(/No apareces en la lista/)).toBeInTheDocument();
  });

  it("busca por nombre o por correo, también entre los de baja", async () => {
    superadmin();
    const persona = abrir(RUTA);
    const buscar = await screen.findByLabelText("Buscar por nombre o correo");
    await persona.type(buscar, "jn@ejem");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /José Núñez/ })).toBeInTheDocument();
    await persona.clear(buscar);
    await persona.type(buscar, "EVA ru");
    expect(screen.queryByRole("list", { name: "Activas" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "De baja" })).toBeInTheDocument();
    await persona.type(buscar, "x");
    expect(screen.getByText("Nadie tiene ese nombre o correo.")).toBeInTheDocument();
  });

  it("si no hay nadie más, lo dice y lleva a invitar", async () => {
    superadmin({ "GET /personas": exito([YO]), "GET /invitaciones": exito([]) });
    const persona = abrir(RUTA);
    expect(await screen.findByText(/Todavía no hay nadie más/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Buscar por nombre o correo")).not.toBeInTheDocument();
    await persona.click(screen.getByRole("link", { name: "Invitar" }));
    expect(await titulo("Invitar")).toBeInTheDocument();
  });

  it("cambia el rol y el centro: avisa de lo que implica, envía solo lo cambiado y vuelve a la lista", async () => {
    const cambiada = { ...ANA, rol: "admin", centro: deCentro(DIRECCION) };
    const api = superadmin({ [DE_ANA]: exito(cambiada) });
    const persona = abrir(RUTA);
    await elegir(persona);
    expect(screen.getByText(ANA.email)).toBeInTheDocument();
    expect(rol("Empleado")).toBeChecked();
    expect(centro()).toHaveValue(NORTE.id);
    expect(screen.queryByText(/volver a iniciar sesión/)).not.toBeInTheDocument();
    await persona.click(rol("Administrador"));
    expect(screen.getByText("Gestionará el centro que elijas y todos los que cuelgan de él.")).toBeInTheDocument();
    expect(screen.getByText(/volver a iniciar sesión/)).toBeInTheDocument();
    expect(screen.queryByText(/centro nuevo/)).not.toBeInTheDocument();
    await persona.selectOptions(centro(), DIRECCION.id);
    expect(screen.getByText(/centro nuevo/)).toBeInTheDocument();
    api.responder({ "GET /personas": exito([cambiada, EVA, JOSE, YO]) });
    await persona.click(boton("Guardar cambios"));
    expect(await screen.findByText("Guardaste los cambios de Ana López.")).toBeInTheDocument();
    expect(api.enviado(DE_ANA)).toEqual([{ rol: "admin", centroCostoId: DIRECCION.id }]);
    expect(await screen.findByRole("button", { name: /Ana López.*Dirección \(CC-0\).*Administrador/ })).toBeInTheDocument();
    // El resultado es de lo último que se hizo: al abrir a otra persona ya no viene a cuento.
    await elegir(persona, JOSE.nombre);
    await persona.click(boton("Volver"));
    await titulo("Personas");
    expect(screen.queryByText("Guardaste los cambios de Ana López.")).not.toBeInTheDocument();
  });

  it("la lista enseña el cambio sin esperar a que se vuelva a cargar, que con mala cobertura tarda", async () => {
    const api = superadmin({ "GET /personas": exito([ANA, YO]), [DE_ANA]: exito({ ...ANA, rol: "admin" }) });
    const persona = abrir(RUTA);
    await elegir(persona);
    api.responder({ "GET /personas": new Promise(() => undefined) });
    await persona.click(rol("Administrador"));
    await persona.click(boton("Guardar cambios"));
    expect(await screen.findByRole("button", { name: /Ana López.*Administrador/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "De baja" })).not.toBeInTheDocument();
  });

  it("volver a lo que había no cuenta como un cambio", async () => {
    const api = superadmin({ [DE_ANA]: exito(ANA) });
    const persona = abrir(RUTA);
    await elegir(persona);
    await persona.click(rol("Administrador"));
    await persona.click(rol("Empleado"));
    expect(screen.queryByText(/volver a iniciar sesión/)).not.toBeInTheDocument();
    await persona.selectOptions(centro(), DIRECCION.id);
    await persona.click(boton("Guardar cambios"));
    await screen.findByText("Guardaste los cambios de Ana López.");
    expect(api.enviado(DE_ANA)).toEqual([{ centroCostoId: DIRECCION.id }]);
  });

  it("RN-09: da de baja con un segundo toque, sin enviar lo que se hubiera tocado", async () => {
    const api = superadmin({ [DE_ANA]: exito({ ...ANA, activo: false }) });
    const persona = abrir(RUTA);
    await elegir(persona);
    expect(screen.queryByText(/jornada abierta/)).not.toBeInTheDocument();
    await persona.click(rol("Administrador"));
    await persona.click(boton("Dar de baja a Ana López"));
    expect(api.enviado(DE_ANA)).toEqual([]);
    await persona.click(boton("¿Seguro? Toca para dar de baja a Ana López"));
    expect(await screen.findByText("Diste de baja a Ana López.")).toBeInTheDocument();
    expect(api.enviado(DE_ANA)).toEqual([{ activo: false }]);
  });

  it("si tiene una jornada abierta, dice que habrá que cerrársela y lleva a Cumplimiento", async () => {
    superadmin({
      "GET /personas": exito([{ ...ANA, jornadaAbierta: true }, YO]),
      "GET /equipo/jornadas": exito({ jornadas: [], siguiente: null }),
    });
    const persona = abrir(RUTA);
    await elegir(persona);
    expect(screen.getByText(/Tiene una jornada abierta/)).toBeInTheDocument();
    await persona.click(screen.getByRole("link", { name: "Cumplimiento" }));
    expect(await titulo("Cumplimiento")).toBeInTheDocument();
  });

  it("RN-08: reactiva a quien está de baja, con otro rol si hace falta", async () => {
    const api = superadmin({ [`PATCH /personas/${EVA.id}`]: exito({ ...EVA, rol: "admin", activo: true }) });
    const persona = abrir(RUTA);
    await elegir(persona, EVA.nombre);
    expect(screen.getByText(/Está de baja/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Dar de baja/ })).not.toBeInTheDocument();
    await persona.click(rol("Administrador"));
    expect(screen.queryByText(/Al guardar/)).not.toBeInTheDocument();
    await persona.click(boton("Reactivar"));
    expect(await screen.findByText("Reactivaste a Eva Ruiz.")).toBeInTheDocument();
    expect(api.enviado(`PATCH /personas/${EVA.id}`)).toEqual([{ rol: "admin", activo: true }]);
  });

  it("mientras guarda no se puede cambiar nada: no iría en lo que se envió", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    superadmin({ [DE_ANA]: new Promise((resolver) => (responder = resolver)) });
    const persona = abrir(RUTA);
    await elegir(persona);
    await persona.click(rol("Administrador"));
    await persona.click(boton("Guardar cambios"));
    expect(rol("Empleado")).toBeDisabled();
    expect(centro()).toBeDisabled();
    expect(boton("Dar de baja a Ana López")).toBeDisabled();
    responder(exito({ ...ANA, rol: "admin" }));
    expect(await screen.findByText("Guardaste los cambios de Ana López.")).toBeInTheDocument();
  });

  it("si falla, dice por qué junto a lo que se intentó y conserva lo elegido", async () => {
    const api = superadmin({ [DE_ANA]: fallo("CENTRO_NO_PERMITIDO") });
    const persona = abrir(RUTA);
    await elegir(persona);
    await persona.selectOptions(centro(), DIRECCION.id);
    await persona.click(boton("Guardar cambios"));
    const formulario = boton("Guardar cambios").closest("form") as HTMLElement;
    expect(await within(formulario).findByRole("alert")).toHaveTextContent("El centro de costo no está dentro de tu alcance.");
    expect(centro()).toHaveValue(DIRECCION.id);
    const baja = within(screen.getByRole("region", { name: "Dar de baja" }));
    expect(baja.queryByRole("alert")).not.toBeInTheDocument();
    api.responder({ [DE_ANA]: fallo("ERROR_INTERNO") });
    await persona.click(boton("Dar de baja a Ana López"));
    await persona.click(boton("¿Seguro? Toca para dar de baja a Ana López"));
    expect(await baja.findByRole("alert")).toBeInTheDocument();
    expect(within(formulario).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("RNF-14: si otro super admin la cambia, lo que no se ha tocado se actualiza y lo demás se conserva", async () => {
    const api = superadmin();
    const persona = abrir(RUTA);
    await elegir(persona);
    await persona.click(rol("Administrador"));
    api.responder({ "GET /personas": exito([{ ...ANA, centro: deCentro(DIRECCION) }, YO]) });
    canalAbierto().avisar({ tema: "personas", propio: false });
    await waitFor(() => expect(centro()).toHaveValue(DIRECCION.id));
    expect(rol("Administrador")).toBeChecked();
  });

  it("RNF-14: lo de las jornadas abiertas también se actualiza solo", async () => {
    const api = superadmin();
    const persona = abrir(RUTA);
    await elegir(persona);
    api.responder({ "GET /personas": exito([{ ...ANA, jornadaAbierta: true }, YO]) });
    canalAbierto().avisar({ tema: "jornadas", propio: false });
    expect(await screen.findByText(/Tiene una jornada abierta/)).toBeInTheDocument();
  });

  it("si ya salió de la pantalla, el resultado no le cierra lo que abriera después", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    const api = superadmin({ [DE_ANA]: new Promise((resolver) => (responder = resolver)) });
    const persona = abrir(RUTA);
    await elegir(persona);
    await persona.click(boton("Guardar cambios"));
    await persona.click(boton("Volver"));
    await elegir(persona, JOSE.nombre);
    const antes = api.enviado("GET /personas").length;
    responder(exito(ANA));
    await waitFor(() => expect(api.enviado("GET /personas").length).toBeGreaterThan(antes));
    expect(await titulo(JOSE.nombre)).toBeInTheDocument();
  });

  it.each(["empleado", "admin"] as const)("RP-01: un %s no llega a la pantalla", async (quien) => {
    const api = simularApi(sesionDe(quien));
    abrir(RUTA);
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(api.enviado("GET /personas")).toEqual([]);
  });

  it("un admin no ve el enlace en Equipo", async () => {
    simularApi(sesionDe("admin"));
    abrir("/equipo");
    expect(await titulo("Equipo")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Personas" })).not.toBeInTheDocument();
  });
});

describe("RP-03: a quien cambian le llega al momento", () => {
  it.each([
    ["le dan de baja", "perfil_inactivo", "Acceso bloqueado"],
    ["le cambian el rol o el centro", "sin_sesion", "Iniciar sesión"],
  ])("si %s con la app abierta, sale de la pantalla", async (_caso, nuevo, encabezado) => {
    const api = simularApi(sesionDe("empleado"));
    abrir();
    await titulo("Inicio");
    api.responder({ "GET /auth/estado": exito({ estado: nuevo }) });
    canalAbierto().avisar({ tema: "personas", propio: true });
    expect(await titulo(encabezado)).toBeInTheDocument();
  });

  it("un cambio en su equipo actualiza lo que el admin tenga a la vista", async () => {
    const solicitudes = "GET /solicitudes/pendientes";
    const api = simularApi(sesionDe("admin"));
    abrir("/equipo");
    await titulo("Equipo");
    await waitFor(() => expect(api.enviado(solicitudes).length).toBeGreaterThan(0));
    const antes = api.enviado(solicitudes).length;
    canalAbierto().avisar({ tema: "personas", propio: false });
    await waitFor(() => expect(api.enviado(solicitudes).length).toBeGreaterThan(antes));
  });
});
