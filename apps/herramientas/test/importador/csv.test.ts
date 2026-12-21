import { describe, expect, it } from "vitest";
import { leerCsvCentros } from "../../src/importador/csv.js";

const CABECERA = "codigo,nombre,padre";
const errores = (texto: string) => {
  const lectura = leerCsvCentros(texto);
  return lectura.ok ? [] : lectura.errores;
};

describe("Importador de CECO: lectura del CSV", () => {
  it("lee el código, el nombre y el padre de cada línea, sin espacios de sobra; sin padre es una raíz", () => {
    expect(leerCsvCentros(`${CABECERA}\nR, Raíz ,\nN,Zona Norte, R \n`)).toEqual({
      ok: true,
      filas: [
        { linea: 2, codigo: "R", nombre: "Raíz", padre: null },
        { linea: 3, codigo: "N", nombre: "Zona Norte", padre: "R" },
      ],
    });
  });

  it("acepta el BOM y los saltos CRLF de Excel, comas entre comillas y las columnas en cualquier orden, con tildes y mayúsculas", () => {
    expect(leerCsvCentros('\uFEFFNombre,Código,PADRE\r\n"Norte, zona 1",N1,R\r\n')).toEqual({
      ok: true,
      filas: [{ linea: 2, codigo: "N1", nombre: "Norte, zona 1", padre: "R" }],
    });
  });

  it("salta las líneas vacías sin perder la cuenta de las líneas", () => {
    expect(leerCsvCentros(`${CABECERA}\n\nR,Raíz,\n,,\nN,Norte,R`)).toEqual({
      ok: true,
      filas: [
        { linea: 3, codigo: "R", nombre: "Raíz", padre: null },
        { linea: 5, codigo: "N", nombre: "Norte", padre: "R" },
      ],
    });
  });

  it("rechaza un archivo vacío o sin centros", () => {
    expect(errores("")).toEqual(["El archivo está vacío."]);
    expect(errores(" \n\n")).toEqual(["El archivo está vacío."]);
    expect(errores(`${CABECERA}\n`)).toEqual(["El archivo no trae ningún centro."]);
  });

  it("exige las tres columnas, sin repetirlas ni añadir otras", () => {
    const formato = "La primera línea debe ser: codigo,nombre,padre";
    expect(errores("codigo,nombre\nR,Raíz")).toEqual([`Faltan columnas: padre. ${formato}`]);
    expect(errores("codigo,nombre,padre,jefe\nR,Raíz,,")).toEqual([`Columnas que no se reconocen: jefe. ${formato}`]);
    expect(errores("codigo,nombre,padre,Código\nR,Raíz,,R")).toEqual([`Columna repetida: codigo. ${formato}`]);
  });

  it("reúne los errores de todas las líneas antes de parar", () => {
    expect(errores(`${CABECERA}\n,Sin código,\nR,,\nN,Norte\nX,"Con\nsalto",R\nY,Bien,R\u0007`)).toEqual([
      "Línea 2: falta el código.",
      "Línea 3: falta el nombre.",
      "Línea 4: tiene 2 campos y deben ser 3.",
      "Línea 5: el nombre no puede llevar saltos de línea ni caracteres de control.",
      "Línea 7: el padre no puede llevar saltos de línea ni caracteres de control.",
    ]);
  });

  it("cuenta las líneas como un editor, también tras un salto CRLF dentro de comillas", () => {
    expect(errores(`${CABECERA}\r\nA,"a\r\nb",\r\n\r\nB,,\r\n`)).toEqual([
      "Línea 2: el nombre no puede llevar saltos de línea ni caracteres de control.",
      "Línea 5: falta el nombre.",
    ]);
    expect(errores(`${CABECERA}\r\nA,"a\r\nb",\r\nB,"sin cerrar,\r\nC,c,\r\n`)).toEqual(["Línea 4: hay unas comillas sin cerrar o mal puestas."]);
    expect(errores(`${CABECERA}\r\nR,"Raíz,\r\n`)).toEqual(["Línea 2: hay unas comillas sin cerrar o mal puestas."]);
    expect(errores(`${CABECERA}\r\nX,"Con\r\nsalto",R\r\n,Sin código,R\r\n`)).toEqual([
      "Línea 2: el nombre no puede llevar saltos de línea ni caracteres de control.",
      "Línea 4: falta el código.",
    ]);
  });

  it("avisa de unas comillas sin cerrar", () => {
    expect(errores(`${CABECERA}\nR,"Raíz,\n`)).toEqual(["Línea 2: hay unas comillas sin cerrar o mal puestas."]);
  });
});
