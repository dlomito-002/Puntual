import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrir, exito, fallo, sesionDe, simularApi } from "./apoyo.js";
import {
  boton,
  campo,
  CENTRAL,
  CREAR,
  habilitado,
  id,
  LISTA,
  NORTE,
  nuevoParque,
  principal,
  radio,
  reescribir,
  RUTA,
  seccionCentros,
  superadmin,
  SUR,
  titulo,
} from "./apoyo-parques.js";

describe("C6: lista de parques", () => {
  it("desde Equipo se llega a la lista, con los desactivados aparte y sus centros", async () => {
    superadmin();
    const persona = abrir("/equipo");
    const enlace = await screen.findByRole("link", { name: "Parques" });
    // Antes que Personas.
    expect(enlace.compareDocumentPosition(screen.getByRole("link", { name: "Personas" }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await persona.click(enlace);
    expect(await titulo("Parques")).toBeInTheDocument();
    const activos = within(await screen.findByRole("list", { name: "Activos" })).getAllByRole("listitem");
    expect(activos.map((fila) => fila.textContent)).toEqual([
      "Parque CentralPQ-01Norte (CC-1) y 1 centro más",
      "Parque del LagoPQ-02Dirección (CC-0) y 2 centros más",
    ]);
    expect(screen.getByRole("heading", { level: 2, name: "Desactivados" })).toBeInTheDocument();
    const desactivados = within(screen.getByRole("list", { name: "Desactivados" })).getAllByRole("listitem");
    expect(desactivados.map((fila) => fila.textContent)).toEqual(["Parque ViejoPQ-00Norte (CC-1)"]);
  });

  it("busca por nombre o por código, también entre los desactivados", async () => {
    superadmin();
    const persona = abrir(RUTA);
    const buscar = await screen.findByLabelText("Buscar por nombre o código");
    await persona.type(buscar, "pq-02");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Parque del Lago/ })).toBeInTheDocument();
    await persona.clear(buscar);
    await persona.type(buscar, "VIEJO");
    expect(screen.queryByRole("list", { name: "Activos" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Desactivados" })).toBeInTheDocument();
    await persona.type(buscar, "x");
    expect(screen.getByText("Ningún parque tiene ese nombre o código.")).toBeInTheDocument();
  });

  it("si no hay parques, lo dice y deja crear el primero", async () => {
    superadmin({ [LISTA]: exito([]) });
    const persona = abrir(RUTA);
    expect(await screen.findByText("Todavía no hay parques. Crea el primero para que la gente pueda marcar.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Buscar por nombre o código")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Desactivados" })).not.toBeInTheDocument();
    await nuevoParque(persona);
    await persona.click(boton("Volver"));
    expect(await titulo("Parques")).toBeInTheDocument();
  });

  it.each(["empleado", "admin"] as const)("RP-01: un %s no llega a la pantalla", async (quien) => {
    const api = simularApi(sesionDe(quien));
    abrir(RUTA);
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(api.enviado(LISTA)).toEqual([]);
  });

  it("RP-01: un admin no ve el enlace en Equipo", async () => {
    simularApi(sesionDe("admin"));
    abrir("/equipo");
    expect(await titulo("Equipo")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Parques" })).not.toBeInTheDocument();
  });
});

describe("C6: nuevo parque", () => {
  const NUEVO = {
    ...CENTRAL,
    id: id(4),
    codigo: "PQ-03",
    nombre: "Parque Nuevo",
    direccion: null,
    latitud: 14.6,
    longitud: -90.5,
    centros: [habilitado(SUR, true)],
  };

  it("RN-06: lo crea con el radio propuesto y sin dirección vacía, y abre su edición para habilitar más centros", async () => {
    const api = superadmin({ [CREAR]: exito(NUEVO) });
    const persona = abrir(RUTA);
    await nuevoParque(persona);
    expect(radio()).toHaveValue(100);
    await persona.type(campo("Código"), " PQ-03 ");
    await persona.type(campo("Nombre"), "Parque Nuevo");
    await persona.type(campo("Latitud"), "14.6");
    await persona.type(campo("Longitud"), "-90.5");
    await persona.selectOptions(principal(), SUR.id);
    // Se abre con lo que respondió el servidor, sin esperar a que se vuelva a cargar la lista.
    api.responder({ [LISTA]: new Promise(() => undefined) });
    await persona.click(boton("Crear parque"));
    expect(await titulo("Parque Nuevo")).toBeInTheDocument();
    expect(api.enviado(CREAR)).toEqual([
      { codigo: "PQ-03", nombre: "Parque Nuevo", latitud: 14.6, longitud: -90.5, radioMetros: 100, centroCostoId: SUR.id },
    ]);
    expect(screen.getByText("Creaste el parque. Si más centros tienen que marcar aquí, habilítalos abajo.")).toBeInTheDocument();
    expect(seccionCentros().getByText("Sur (CC-2)")).toBeInTheDocument();
    await persona.click(boton("Volver"));
    expect(await screen.findByRole("button", { name: /Parque Nuevo/ })).toBeInTheDocument();
  });

  it("si el código ya existe, lo dice y conserva lo escrito", async () => {
    superadmin({ [CREAR]: fallo("PARQUE_CODIGO_REPETIDO") });
    const persona = abrir(RUTA);
    await nuevoParque(persona);
    await persona.type(campo("Código"), "PQ-01");
    await persona.type(campo("Nombre"), "Otro parque");
    await persona.type(campo("Dirección (opcional)"), "Calle 1");
    await persona.type(campo("Latitud"), "14.6");
    await persona.type(campo("Longitud"), "-90.5");
    await persona.selectOptions(principal(), NORTE.id);
    await persona.click(boton("Crear parque"));
    const form = boton("Crear parque").closest("form") as HTMLElement;
    expect(await within(form).findByRole("alert")).toHaveTextContent("Ya hay un parque con ese código en la empresa.");
    expect(screen.getByRole("heading", { level: 1, name: "Nuevo parque" })).toBeInTheDocument();
    expect(campo("Código")).toHaveValue("PQ-01");
    expect(campo("Dirección (opcional)")).toHaveValue("Calle 1");
    expect(principal()).toHaveValue(NORTE.id);
  });

  it("pegar las dos coordenadas, como las copia Google Maps, rellena la latitud y la longitud", async () => {
    superadmin();
    const persona = abrir(RUTA);
    await nuevoParque(persona);
    expect(screen.getByText("Puedes pegar las dos coordenadas juntas, como las copia Google Maps.")).toBeInTheDocument();
    await persona.click(campo("Latitud"));
    await persona.paste("14.634915, -90.506882");
    expect(campo("Latitud")).toHaveValue(14.634915);
    expect(campo("Longitud")).toHaveValue(-90.506882);
    await persona.clear(campo("Longitud"));
    await persona.paste("14.5;-90.25");
    expect(campo("Latitud")).toHaveValue(14.5);
    expect(campo("Longitud")).toHaveValue(-90.25);
  });

  it("pegar un solo número lo deja en su campo", async () => {
    superadmin();
    const persona = abrir(RUTA);
    await nuevoParque(persona);
    await persona.click(campo("Latitud"));
    await persona.paste("14.5");
    expect(campo("Latitud")).toHaveValue(14.5);
    expect(campo("Longitud")).toHaveValue(null);
  });
});

describe("C6: la ubicación del dispositivo", () => {
  let gps: (bien: PositionCallback, mal: PositionErrorCallback) => void;
  const pedirPosicion = vi.fn<Geolocation["getCurrentPosition"]>((bien, mal) => gps(bien, mal ?? (() => undefined)));
  const situar = (accuracy: number) => {
    gps = (bien) => bien({ coords: { latitude: 14.6349153456, longitude: -90.5068823456, accuracy } } as GeolocationPosition);
  };

  beforeEach(() => {
    pedirPosicion.mockClear();
    situar(12);
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: pedirPosicion } });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, "geolocation");
  });

  it("solo al tocar el botón: rellena con 6 decimales y enseña la geocerca en un croquis que sigue al formulario", async () => {
    superadmin();
    const persona = abrir(RUTA);
    await nuevoParque(persona);
    expect(pedirPosicion).not.toHaveBeenCalled();
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
    await persona.click(boton("Usar mi ubicación actual"));
    expect(await screen.findByText(/Estás a 0 m del centro de este parque, que abarca 100 m/)).toBeInTheDocument();
    expect(campo("Latitud")).toHaveValue(14.634915);
    expect(campo("Longitud")).toHaveValue(-90.506882);
    expect(screen.queryByText(/El GPS tiene una precisión/)).not.toBeInTheDocument();
    await persona.type(campo("Nombre"), "Parque Nuevo");
    await reescribir(persona, "Radio de la geocerca (metros)", "250");
    expect(screen.getByText(/del centro de Parque Nuevo, que abarca 250 m/)).toBeInTheDocument();
    await persona.clear(radio());
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  });

  it("avisa si el GPS es poco preciso", async () => {
    situar(120);
    superadmin();
    const persona = abrir(RUTA);
    await nuevoParque(persona);
    await persona.click(boton("Usar mi ubicación actual"));
    expect(
      await screen.findByText(
        "El GPS tiene una precisión de ±120 m: la ubicación puede no ser exacta. Prueba en un sitio despejado.",
      ),
    ).toBeInTheDocument();
  });

  it("si no hay ubicación, dice por qué y no toca los campos", async () => {
    gps = (_bien, mal) => mal({ code: 1 } as GeolocationPositionError);
    superadmin();
    const persona = abrir(RUTA);
    await nuevoParque(persona);
    await persona.click(boton("Usar mi ubicación actual"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/no tiene permiso para ver tu ubicación/);
    expect(campo("Latitud")).toHaveValue(null);
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  });
});
