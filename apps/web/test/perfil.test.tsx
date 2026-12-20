import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { leerTema } from "../src/datos/tema.js";
import { abrir, CONTRASENA, estado, exito, fallo, PERFIL, sesionDe, simularApi } from "./apoyo.js";

const tema = () => document.documentElement.dataset["tema"];

describe("A6: perfil", () => {
  it("muestra los datos de la cuenta", async () => {
    simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
    abrir("/perfil");
    expect(await screen.findByText("ana@ejemplo.test")).toBeInTheDocument();
    expect(screen.getByText("Empleado")).toBeInTheDocument();
  });

  it.each([
    ["admin", "Administrador"],
    ["superadmin", "Super administrador"],
  ] as const)("el rol %s se lee «%s»", async (rol, nombre) => {
    simularApi(sesionDe(rol));
    abrir("/perfil");
    expect(await screen.findByText(nombre)).toBeInTheDocument();
  });

  it("cambia la contraseña y vacía el formulario", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("activo"),
      "GET /yo": exito(PERFIL),
      "POST /auth/contrasena": fallo("CONTRASENA_INCORRECTA"),
    });
    const persona = abrir("/perfil");
    await persona.type(await screen.findByLabelText("Contraseña actual"), "otra");
    await persona.type(screen.getByLabelText("Contraseña nueva"), CONTRASENA);
    await persona.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("La contraseña actual no es correcta.");

    api.responder({ "POST /auth/contrasena": exito({ cambiada: true }) });
    await persona.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByText("Contraseña cambiada.")).toBeInTheDocument();
    expect(screen.getByLabelText("Contraseña actual")).toHaveValue("");
  });

  it("recuerda el tema elegido en este dispositivo", async () => {
    simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
    const persona = abrir("/perfil");
    await persona.click(await screen.findByRole("radio", { name: "Oscuro" }));
    expect(tema()).toBe("oscuro");
    expect(leerTema()).toBe("oscuro");
  });

  it("el atajo alterna entre claro y oscuro a partir de lo que se ve", async () => {
    simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
    const persona = abrir("/");
    await persona.click(await screen.findByRole("button", { name: "Cambiar a tema oscuro" }));
    expect(tema()).toBe("oscuro");
    await persona.click(screen.getByRole("button", { name: "Cambiar a tema claro" }));
    expect(tema()).toBe("claro");
  });

  it("ignora un tema guardado que no existe", () => {
    localStorage.setItem("carrousel.tema", "fucsia");
    expect(leerTema()).toBe("automatico");
  });
});
