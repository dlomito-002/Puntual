import { describe, expect, it } from "vitest";
import { csvHorasExtra, type HorasExtra, mesDe, minutosSolicitados, totalesHorasExtra } from "../../src/index.js";

const ZONA = "America/Guatemala";
const JARDINES = { id: "1", codigo: "CC-1", nombre: "Jardines" };
const OBRAS = { id: "2", codigo: "CC-2", nombre: "Obras" };

/** Instante del 14 de diciembre de 2026 en la empresa (UTC-6). */
const el14 = (hora: string): Date => new Date(`2026-12-14T${hora}-06:00`);
const horas = (cambios: Partial<HorasExtra> = {}): HorasExtra => ({
  empleado: { nombre: "Luis Paz" },
  parque: { nombre: "Parque Central" },
  centro: JARDINES,
  estado: "aprobada",
  inicio: el14("17:00:00"),
  fin: el14("18:05:00"),
  revisor: "Eva Ruiz",
  ...cambios,
});
const filas = (csv: string): string[] => csv.replace("\uFEFF", "").split("\r\n");

describe("C8: totales del reporte de horas extras", () => {
  it("suma las aprobadas y las pendientes, en total y por centro de costo; las demás no cuentan", () => {
    expect(
      totalesHorasExtra([
        horas({ centro: OBRAS }),
        horas(),
        horas({ fin: el14("17:30:00") }),
        horas({ estado: "pendiente", fin: el14("19:00:00"), revisor: null }),
        horas({ estado: "rechazada" }),
        horas({ estado: "cancelada", centro: OBRAS }),
      ]),
    ).toEqual({
      aprobadas: 160,
      pendientes: 120,
      porCentro: [
        { centro: JARDINES, aprobadas: 95, pendientes: 120 },
        { centro: OBRAS, aprobadas: 65, pendientes: 0 },
      ],
    });
  });

  it("un centro que solo tiene rechazadas o canceladas no sale", () => {
    expect(totalesHorasExtra([horas({ estado: "rechazada" }), horas({ estado: "cancelada" })])).toEqual({
      aprobadas: 0,
      pendientes: 0,
      porCentro: [],
    });
  });

  it("dos centros con el mismo nombre no se mezclan, y se ordenan por nombre y código como en español", () => {
    const arboles = { id: "3", codigo: "CC-9", nombre: "Árboles" };
    const otroJardines = { id: "4", codigo: "CC-0", nombre: "Jardines" };
    const { porCentro } = totalesHorasExtra([OBRAS, JARDINES, otroJardines, arboles].map((centro) => horas({ centro })));
    expect(porCentro.map(({ centro, aprobadas }) => [centro.id, aprobadas])).toEqual([
      ["3", 65],
      ["4", 65],
      ["1", 65],
      ["2", 65],
    ]);
  });

  it("cada solicitud cuenta sus minutos enteros: el total es la suma de lo que se lee en cada una", () => {
    const conSegundos = horas({ inicio: el14("17:00:40"), fin: el14("18:01:20") });
    expect(minutosSolicitados(conSegundos)).toBe(60);
    expect(totalesHorasExtra([conSegundos, conSegundos]).aprobadas).toBe(120);
  });
});

describe("C8: CSV de horas extras (RNF-20)", () => {
  it("una fila por solicitud, con las horas en la zona de la empresa (RN-33)", () => {
    const csv = csvHorasExtra([horas(), horas({ estado: "pendiente", fin: el14("18:00:00"), revisor: null })], ZONA);
    expect(filas(csv)).toEqual([
      "Empleado,Lugar,Código del centro,Centro de costo,Estado,Inicio,Fin,Horas,Minutos,Revisor",
      "Luis Paz,Parque Central,CC-1,Jardines,Aprobada,2026-12-14 17:00,2026-12-14 18:05,1.08,65,Eva Ruiz",
      "Luis Paz,Parque Central,CC-1,Jardines,Pendiente,2026-12-14 17:00,2026-12-14 18:00,1.00,60,",
      "",
    ]);
  });

  it("empieza con la marca de UTF-8, sin la que Excel estropea las tildes", () => {
    expect(csvHorasExtra([], ZONA).startsWith("\uFEFFEmpleado,")).toBe(true);
  });

  it("entrecomilla lo que lleva comas, comillas o saltos de línea", () => {
    const [, fila] = csvHorasExtra(
      [horas({ empleado: { nombre: "Paz, Luis" }, parque: { nombre: "Norte\nAnexo" }, centro: { ...JARDINES, nombre: 'El "Alto"' }, revisor: "Eva\rRuiz" })],
      ZONA,
    ).split("\r\n");
    expect(fila).toBe(
      '"Paz, Luis","Norte\nAnexo",CC-1,"El ""Alto""",Aprobada,2026-12-14 17:00,2026-12-14 18:05,1.08,65,"Eva\rRuiz"',
    );
  });

  it.each(["=", "+", "-", "@", "\t", "\r", "\n"])("un nombre que empieza por %j no se ejecuta como fórmula al abrirlo", (signo) => {
    const peligroso = `${signo}HYPERLINK(1)`;
    const csv = csvHorasExtra(
      [
        horas({
          empleado: { nombre: peligroso },
          parque: { nombre: peligroso },
          centro: { id: "1", codigo: peligroso, nombre: peligroso },
          revisor: peligroso,
        }),
      ],
      ZONA,
    );
    expect(csv.split(`'${signo}HYPERLINK(1)`)).toHaveLength(6);
    expect(csv.split("HYPERLINK")).toHaveLength(6);
  });
});

describe("C8: el mes en curso, que es el periodo con el que se abre", () => {
  it.each([
    ["2026-12-19T18:00:00Z", ZONA, "2026-12-01", "2026-12-31"],
    ["2028-02-10T18:00:00Z", ZONA, "2028-02-01", "2028-02-29"],
    // Ya es enero en UTC, pero no en la empresa (RN-33).
    ["2027-01-01T05:59:59Z", ZONA, "2026-12-01", "2026-12-31"],
    ["2027-01-01T06:00:00Z", ZONA, "2027-01-01", "2027-01-31"],
    ["2026-12-31T15:00:00Z", "Asia/Tokyo", "2027-01-01", "2027-01-31"],
  ])("%s en %s: del %s al %s", (ahora, zona, desde, hasta) => {
    expect(mesDe(new Date(ahora), zona)).toEqual({ desde, hasta });
  });
});
