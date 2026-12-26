import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrir, exito, fallo, sesionDe, simularApi } from "./apoyo.js";
import { canalAbierto } from "./canal-simulado.js";

const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f7${String(n).padStart(3, "0")}`;
const JARDINES = { id: id(1), codigo: "CC-1", nombre: "Jardines" };
const OBRAS = { id: id(2), codigo: "CC-2", nombre: "Obras" };
/** Lunes 14 de 17:00 a 18:05 en la empresa (UTC-6). */
const APROBADA = {
  id: id(10),
  empleado: { id: id(20), nombre: "Luis Paz" },
  parque: { id: id(30), nombre: "Parque Central" },
  centro: JARDINES,
  estado: "aprobada",
  inicio: "2026-12-14T23:00:00.000Z",
  fin: "2026-12-15T00:05:00.000Z",
  revisor: "Eva Ruiz",
};
const PENDIENTE = {
  ...APROBADA,
  id: id(11),
  empleado: { id: id(21), nombre: "Ana Gil" },
  centro: OBRAS,
  estado: "pendiente",
  fin: "2026-12-15T01:00:00.000Z",
  revisor: null,
};
const RUTA = "/equipo/reporte";
const de = (desde: string, hasta: string) => `GET /solicitudes/reporte?desde=${desde}&hasta=${hasta}`;
const DICIEMBRE = de("2026-12-01", "2026-12-31");
const admin = (respuestas: object = {}) =>
  simularApi({ ...sesionDe("admin"), [DICIEMBRE]: exito([PENDIENTE, APROBADA]), ...respuestas });
const lista = () => screen.findByRole("list", { name: "Solicitudes" });
const filas = async () => within(await lista()).getAllByRole("listitem");
const totales = async () => {
  const region = within(await screen.findByRole("region", { name: "Totales" }));
  return region.getAllByRole("definition").map(({ textContent }) => textContent);
};

describe("C8: reporte de horas extras", () => {
  beforeEach(() => {
    // Ya es enero en UTC y en el teléfono, pero no en la empresa (RN-33).
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T03:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("desde Equipo se abre el mes en curso, con sus totales y cada solicitud", async () => {
    admin();
    const persona = abrir("/equipo");
    await persona.click(await screen.findByRole("link", { name: "Reporte de horas extras" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Reporte de horas extras" })).toBeInTheDocument();
    expect(await totales()).toEqual(["1 h 05 min", "2 h 00 min"]);
    expect(screen.getByRole("heading", { level: 2, name: "Del 1 dic 2026 al 31 dic 2026" })).toBeInTheDocument();
    expect(screen.getByLabelText("Desde")).toHaveValue("2026-12-01");
    expect(screen.getByLabelText("Hasta")).toHaveValue("2026-12-31");
    const [pendiente, aprobada] = await filas();
    expect(pendiente).toHaveTextContent("Ana Gil");
    expect(pendiente).toHaveTextContent("Pendiente");
    expect(pendiente).not.toHaveTextContent("Revisó");
    expect(aprobada).toHaveTextContent("Luis Paz");
    expect(aprobada).toHaveTextContent("lun, 14 dic, 17:00 – 18:05 (1 h 05 min)");
    expect(aprobada).toHaveTextContent("Parque Central, Jardines (CC-1)");
    expect(aprobada).toHaveTextContent("Aprobada");
    expect(aprobada).toHaveTextContent("Revisó: Eva Ruiz");
  });

  it("suma las horas de cada centro de costo", async () => {
    admin();
    abrir(RUTA);
    const tabla = within(await screen.findByRole("table", { name: "Por centro de costo" }));
    const textos = tabla.getAllByRole("row").map((fila) => [...fila.children].map(({ textContent }) => textContent));
    expect(textos).toEqual([
      ["Centro de costo", "Aprobadas", "Pendientes"],
      ["Jardines (CC-1)", "1 h 05 min", "0 h 00 min"],
      ["Obras (CC-2)", "0 h 00 min", "2 h 00 min"],
    ]);
  });

  it("filtra por estado sin tocar los totales ni volver a preguntar al servidor", async () => {
    const api = admin();
    const persona = abrir(RUTA);
    expect(await filas()).toHaveLength(2);
    const peticiones = api.enviado(DICIEMBRE).length;
    await persona.selectOptions(screen.getByLabelText("Estado"), "Aprobada");
    expect(await filas()).toHaveLength(1);
    expect(await lista()).toHaveTextContent("Luis Paz");
    expect(await totales()).toEqual(["1 h 05 min", "2 h 00 min"]);
    await persona.selectOptions(screen.getByLabelText("Estado"), "Rechazada");
    expect(await screen.findByText("No hay solicitudes con ese estado.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Descargar CSV" })).not.toBeInTheDocument();
    await persona.selectOptions(screen.getByLabelText("Estado"), "Todos");
    expect(await filas()).toHaveLength(2);
    expect(api.enviado(DICIEMBRE)).toHaveLength(peticiones);
  });

  it("cambia de periodo al consultar, no mientras se escribe, y conserva el estado elegido", async () => {
    const quincena = de("2026-11-16", "2026-11-30");
    const api = admin({ [quincena]: exito([APROBADA, PENDIENTE, { ...APROBADA, id: id(12) }]) });
    const persona = abrir(`${RUTA}?estado=aprobada`);
    expect(await filas()).toHaveLength(1);
    const escribir = async (etiqueta: string, fecha: string) => {
      await persona.clear(screen.getByLabelText(etiqueta));
      await persona.type(screen.getByLabelText(etiqueta), fecha);
    };
    await escribir("Desde", "2026-11-16");
    await escribir("Hasta", "2026-11-30");
    expect(api.enviado(quincena)).toEqual([]);
    await persona.click(screen.getByRole("button", { name: "Consultar" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Del 16 nov 2026 al 30 nov 2026" })).toBeInTheDocument();
    expect(await filas()).toHaveLength(2);
    expect(screen.getByLabelText("Estado")).toHaveValue("aprobada");
  });

  it("no consulta un periodo al revés", async () => {
    admin();
    const persona = abrir(RUTA);
    await filas();
    await persona.clear(screen.getByLabelText("Desde"));
    await persona.type(screen.getByLabelText("Desde"), "2027-01-01");
    // Pedir otro periodo sería una petición no prevista, y fallaría.
    await persona.click(screen.getByRole("button", { name: "Consultar" }));
    expect(screen.getByLabelText("Hasta")).toBeInvalid();
    expect(screen.getByRole("heading", { level: 2, name: "Del 1 dic 2026 al 31 dic 2026" })).toBeInTheDocument();
  });

  it("el periodo y el estado van en la dirección; lo que no vale se ignora", async () => {
    admin({ [de("2026-11-01", "2026-11-30")]: exito([APROBADA]) });
    abrir(`${RUTA}?desde=2026-11-01&hasta=2026-11-30&estado=aprobada`);
    expect(await filas()).toHaveLength(1);
    expect(screen.getByLabelText("Estado")).toHaveValue("aprobada");
  });

  it.each(["?desde=2026-11-01", "?desde=2026-02-30&hasta=2026-03-01", "?desde=2026-11-02&hasta=2026-11-01", "?estado=otro"])(
    "con una dirección que no vale muestra el mes en curso: %s",
    async (consulta) => {
      admin();
      abrir(`${RUTA}${consulta}`);
      expect(await filas()).toHaveLength(2);
      expect(screen.getByLabelText("Desde")).toHaveValue("2026-12-01");
      expect(screen.getByLabelText("Estado")).toHaveValue("");
    },
  );

  it("sin solicitudes lo dice, y no hay nada que descargar", async () => {
    admin({ [DICIEMBRE]: exito([]) });
    abrir(RUTA);
    expect(await screen.findByText("No hay solicitudes de horas extras en este periodo.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Descargar CSV" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("si no caben todas explica qué hacer, y el periodo se puede cambiar", async () => {
    admin({ [DICIEMBRE]: fallo("REPORTE_DEMASIADO_GRANDE") });
    abrir(RUTA);
    expect(await screen.findByRole("alert")).toHaveTextContent("Elige uno más corto");
    expect(screen.getByLabelText("Desde")).toBeEnabled();
  });

  it("una lista larga se muestra por partes, y los totales son de todas", async () => {
    const muchas = Array.from({ length: 120 }, (_, n) => ({ ...APROBADA, id: id(100 + n) }));
    admin({ [DICIEMBRE]: exito(muchas) });
    const persona = abrir(RUTA);
    expect(await filas()).toHaveLength(50);
    expect((await totales())[0]).toBe("130 h 00 min");
    await persona.click(screen.getByRole("button", { name: "Ver más" }));
    await persona.click(screen.getByRole("button", { name: "Ver más" }));
    expect(await filas()).toHaveLength(120);
    expect(screen.queryByRole("button", { name: "Ver más" })).not.toBeInTheDocument();
    await persona.selectOptions(screen.getByLabelText("Estado"), "Aprobada");
    expect(await filas()).toHaveLength(50);
  });

  describe("CSV", () => {
    let archivo: { nombre: string; blob: Blob } | undefined;
    let blob: Blob;
    beforeEach(() => {
      archivo = undefined;
      vi.stubGlobal("URL", Object.assign(URL, {
        createObjectURL: (nuevo: Blob) => {
          blob = nuevo;
          return "blob:prueba";
        },
        revokeObjectURL: vi.fn(),
      }));
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.href).toBe("blob:prueba");
        archivo = { nombre: this.download, blob };
      });
    });
    const contenido = async () => new TextDecoder("utf-8", { ignoreBOM: true }).decode(await archivo?.blob.arrayBuffer());

    it("descarga todas las del periodo, también las que no caben en pantalla", async () => {
      admin({ [DICIEMBRE]: exito(Array.from({ length: 60 }, (_, n) => ({ ...APROBADA, id: id(100 + n) }))) });
      const persona = abrir(RUTA);
      await persona.click(await screen.findByRole("button", { name: "Descargar CSV" }));
      expect(archivo?.nombre).toBe("horas-extras-2026-12-01-a-2026-12-31.csv");
      expect(archivo?.blob.type).toBe("text/csv;charset=utf-8");
      const texto = await contenido();
      expect(texto.startsWith("\uFEFFEmpleado,")).toBe(true);
      expect(texto.trimEnd().split("\r\n")).toHaveLength(61);
      expect(texto).toContain("Luis Paz,Parque Central,CC-1,Jardines,Aprobada,2026-12-14 17:00,2026-12-14 18:05,1.08,65,Eva Ruiz");
    });

    it("con un estado elegido lleva solo esas, y el nombre del archivo lo dice", async () => {
      admin();
      const persona = abrir(`${RUTA}?estado=pendiente`);
      await persona.click(await screen.findByRole("button", { name: "Descargar CSV" }));
      expect(archivo?.nombre).toBe("horas-extras-pendiente-2026-12-01-a-2026-12-31.csv");
      const texto = await contenido();
      expect(texto).toContain("Ana Gil");
      expect(texto).not.toContain("Luis Paz");
    });

    describe("en la APK, donde el WebView no descarga archivos", () => {
      const enLaApk = (nativePromise: (complemento: string) => Promise<unknown>) => {
        const espia = vi.fn(nativePromise);
        vi.stubGlobal("Capacitor", { nativePromise: espia, isPluginAvailable: () => true });
        return () => espia.mock.calls.filter(([complemento]) => complemento === "Archivos");
      };

      it("lo guarda Android donde elija la persona", async () => {
        admin();
        const pedidos = enLaApk(() => Promise.resolve());
        const persona = abrir(RUTA);
        await persona.click(await screen.findByRole("button", { name: "Descargar CSV" }));

        await waitFor(() => expect(pedidos()).toHaveLength(1));
        expect(pedidos()[0]).toEqual([
          "Archivos",
          "guardarCsv",
          { nombre: "horas-extras-2026-12-01-a-2026-12-31.csv", contenido: expect.stringMatching(/^\uFEFFEmpleado,[^]*Luis Paz/) },
        ]);
        expect(archivo).toBeUndefined();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      });

      it("mientras se elige dónde, no se puede pedir otra vez", async () => {
        admin();
        enLaApk(() => new Promise(() => undefined));
        const persona = abrir(RUTA);
        const boton = await screen.findByRole("button", { name: "Descargar CSV" });
        await persona.click(boton);
        await waitFor(() => expect(boton).toBeDisabled());
      });

      it("si no se pudo guardar, o la APK es anterior y no sabe, lo dice", async () => {
        admin();
        enLaApk(() => Promise.reject(new Error("unable to find plugin : Archivos")));
        const persona = abrir(RUTA);
        await persona.click(await screen.findByRole("button", { name: "Descargar CSV" }));
        expect(await screen.findByRole("alert")).toHaveTextContent(
          "No se pudo guardar el archivo. Inténtalo de nuevo o descárgalo desde el navegador.",
        );
      });
    });
  });

  it.each([
    ["llega o se resuelve una del equipo", { tema: "solicitudes", propio: false }],
    ["cambia una propia", { tema: "solicitudes", propio: true }],
    ["cambia la zona horaria", { tema: "empresa", propio: false }],
  ] as const)("RNF-14: se actualiza sola cuando %s", async (_, aviso) => {
    const api = admin();
    abrir(RUTA);
    expect(await filas()).toHaveLength(2);
    api.responder({ [DICIEMBRE]: exito([{ ...PENDIENTE, estado: "aprobada", revisor: "Eva Ruiz" }, APROBADA]) });
    canalAbierto().avisar(aviso);
    await waitFor(async () => expect(await totales()).toEqual(["3 h 05 min", "0 h 00 min"]));
  });

  it("RP-01: un empleado no entra", async () => {
    simularApi(sesionDe("empleado"));
    abrir(RUTA);
    expect(await screen.findByRole("heading", { name: "Inicio" })).toBeInTheDocument();
  });
});
