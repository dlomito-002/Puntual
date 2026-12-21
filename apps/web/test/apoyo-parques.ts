import { screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { exito, sesionDe, simularApi } from "./apoyo.js";

/** Datos y ayudas de las pruebas de C6 (parques). */
export const id = (n: number) => `5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f6d${String(n).padStart(2, "0")}`;
export const DIRECCION = { id: id(10), codigo: "CC-0", nombre: "Dirección", padreId: null };
export const NORTE = { id: id(11), codigo: "CC-1", nombre: "Norte", padreId: DIRECCION.id };
export const SUR = { id: id(12), codigo: "CC-2", nombre: "Sur", padreId: DIRECCION.id };
export const habilitado = ({ id, codigo, nombre }: { id: string; codigo: string; nombre: string }, principal = false, activo = true) => ({
  id,
  codigo,
  nombre,
  principal,
  activo,
});
export const CENTRAL = {
  id: id(1),
  codigo: "PQ-01",
  nombre: "Parque Central",
  direccion: "6a avenida, zona 1",
  latitud: 14.6349,
  longitud: -90.5069,
  radioMetros: 100,
  activo: true,
  centros: [habilitado(NORTE, true), habilitado(SUR)],
};
export const LAGO = {
  ...CENTRAL,
  id: id(2),
  codigo: "PQ-02",
  nombre: "Parque del Lago",
  direccion: null,
  centros: [habilitado(DIRECCION, true), habilitado(NORTE), habilitado(SUR)],
};
export const VIEJO = {
  ...CENTRAL,
  id: id(3),
  codigo: "PQ-00",
  nombre: "Parque Viejo",
  activo: false,
  centros: [habilitado(NORTE, true), habilitado(SUR, false, false)],
};
export const RUTA = "/equipo/parques";
export const LISTA = "GET /empresa/parques";
export const CREAR = "POST /empresa/parques";
export const DE_CENTRAL = `PATCH /empresa/parques/${CENTRAL.id}`;
export const centroDe = (parque: { id: string }, centro: { id: string }) => `PUT /empresa/parques/${parque.id}/centros/${centro.id}`;

export const superadmin = (respuestas: object = {}) =>
  simularApi({
    ...sesionDe("superadmin"),
    [LISTA]: exito([CENTRAL, LAGO, VIEJO]),
    "GET /centros": exito([DIRECCION, NORTE, SUR]),
    ...respuestas,
  });
export const titulo = (name: string) => screen.findByRole("heading", { level: 1, name });
export const campo = (etiqueta: string) => screen.getByLabelText(etiqueta);
export const radio = () => campo("Radio de la geocerca (metros)");
export const principal = () => campo("Centro principal");
export const boton = (name: string) => screen.getByRole("button", { name });
export const seccionCentros = () => within(screen.getByRole("region", { name: "Centros de costo" }));
export const formulario = () => boton("Guardar cambios").closest("form") as HTMLElement;
const esperarCentros = () => within(principal()).findByRole("option", { name: /Norte/ });
export const elegir = async (persona: UserEvent, nombre = CENTRAL.nombre) => {
  await persona.click(await screen.findByRole("button", { name: new RegExp(nombre) }));
  await titulo(nombre);
  await esperarCentros();
};
export const reescribir = async (persona: UserEvent, etiqueta: string, texto: string) => {
  await persona.clear(campo(etiqueta));
  await persona.type(campo(etiqueta), texto);
};
export const nuevoParque = async (persona: UserEvent) => {
  await persona.click(await screen.findByRole("button", { name: "Nuevo parque" }));
  await titulo("Nuevo parque");
  await esperarCentros();
};
