import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { abrir, exito, fallo } from "./apoyo.js";
import {
  boton,
  campo,
  CENTRAL,
  centroDe,
  DE_CENTRAL,
  DIRECCION,
  elegir,
  formulario,
  habilitado,
  LAGO,
  LISTA,
  NORTE,
  principal,
  radio,
  reescribir,
  RUTA,
  seccionCentros,
  superadmin,
  SUR,
  titulo,
  VIEJO,
} from "./apoyo-parques.js";
import { canalAbierto } from "./canal-simulado.js";

describe("C6: editar un parque", () => {
  it("parte de lo guardado, envía solo lo cambiado y vuelve a la lista, que lo enseña al momento", async () => {
    const cambiado = { ...CENTRAL, nombre: "Parque Central Norte", radioMetros: 150 };
    const api = superadmin({ [DE_CENTRAL]: exito(cambiado) });
    const persona = abrir(RUTA);
    await elegir(persona);
    expect(campo("Código")).toHaveValue("PQ-01");
    expect(campo("Dirección (opcional)")).toHaveValue("6a avenida, zona 1");
    expect(campo("Latitud")).toHaveValue(14.6349);
    expect(campo("Longitud")).toHaveValue(-90.5069);
    expect(radio()).toHaveValue(100);
    expect(principal()).toHaveValue(NORTE.id);
    await reescribir(persona, "Nombre", "Parque Central Norte");
    await reescribir(persona, "Radio de la geocerca (metros)", "150");
    api.responder({ [LISTA]: new Promise(() => undefined) });
    await persona.click(boton("Guardar cambios"));
    expect(await screen.findByText("Guardaste los cambios de Parque Central Norte.")).toBeInTheDocument();
    expect(api.enviado(DE_CENTRAL)).toEqual([{ nombre: "Parque Central Norte", radioMetros: 150 }]);
    expect(screen.getByRole("button", { name: /Parque Central Norte/ })).toBeInTheDocument();
    // El resultado es de lo último que se hizo: al abrir otro ya no viene a cuento.
    await elegir(persona, LAGO.nombre);
    await persona.click(boton("Volver"));
    await titulo("Parques");
    expect(screen.queryByText(/Guardaste los cambios/)).not.toBeInTheDocument();
  });

  it("volver a lo que había no cuenta como un cambio, y una dirección vacía la borra", async () => {
    const api = superadmin({ [DE_CENTRAL]: exito({ ...CENTRAL, direccion: null }) });
    const persona = abrir(RUTA);
    await elegir(persona);
    await reescribir(persona, "Latitud", "14.63490");
    await persona.type(campo("Nombre"), "x{Backspace}");
    await persona.selectOptions(principal(), SUR.id);
    await persona.selectOptions(principal(), NORTE.id);
    expect(screen.queryByText(/vale la geocerca de cuando entró/)).not.toBeInTheDocument();
    expect(screen.queryByText(/centro principal anterior/)).not.toBeInTheDocument();
    await persona.clear(campo("Dirección (opcional)"));
    await persona.click(boton("Guardar cambios"));
    await screen.findByText("Guardaste los cambios de Parque Central.");
    expect(api.enviado(DE_CENTRAL)).toEqual([{ direccion: "" }]);
  });

  it("RN-06: al cambiar el centro principal avisa de que el anterior deja de estar habilitado, y se queda para reactivarlo", async () => {
    const conSur = { ...CENTRAL, centros: [habilitado(SUR, true), habilitado(NORTE, false, false)] };
    const api = superadmin({ [DE_CENTRAL]: exito(conSur) });
    const persona = abrir(RUTA);
    await elegir(persona);
    expect(screen.queryByText(/centro principal anterior/)).not.toBeInTheDocument();
    await persona.selectOptions(principal(), SUR.id);
    expect(
      screen.getByText(
        "El centro principal anterior dejará de estar habilitado aquí. Si su gente tiene que seguir marcando en este parque, podrás volver a activarlo abajo al guardar.",
      ),
    ).toBeInTheDocument();
    api.responder({ [LISTA]: new Promise(() => undefined) });
    await persona.click(boton("Guardar cambios"));
    expect(
      await screen.findByText(
        "Guardaste los cambios. El centro principal anterior quedó desactivado: si su gente tiene que seguir marcando aquí, actívalo abajo.",
      ),
    ).toBeInTheDocument();
    expect(api.enviado(DE_CENTRAL)).toEqual([{ centroCostoId: SUR.id }]);
    expect(await titulo("Parque Central")).toBeInTheDocument();
    expect(principal()).toHaveValue(SUR.id);
    expect(screen.queryByText(/dejará de estar habilitado/)).not.toBeInTheDocument();
    expect(seccionCentros().getByRole("button", { name: "Activar Norte (CC-1)" })).toBeInTheDocument();
  });

  it("RN-14: al mover o agrandar la geocerca avisa de que quien está dentro sale igual", async () => {
    superadmin();
    const persona = abrir(RUTA);
    await elegir(persona);
    const aviso = "Quien esté dentro ahora podrá marcar la salida igual: vale la geocerca de cuando entró.";
    await reescribir(persona, "Radio de la geocerca (metros)", "300");
    expect(screen.getByText(aviso)).toBeInTheDocument();
    await reescribir(persona, "Radio de la geocerca (metros)", "100");
    expect(screen.queryByText(aviso)).not.toBeInTheDocument();
    await reescribir(persona, "Longitud", "-90.6");
    expect(screen.getByText(aviso)).toBeInTheDocument();
  });

  it("RN-17: desactiva con un segundo toque, sin enviar lo que se hubiera tocado", async () => {
    const api = superadmin({ [DE_CENTRAL]: exito({ ...CENTRAL, activo: false }) });
    const persona = abrir(RUTA);
    await elegir(persona);
    const seccion = within(screen.getByRole("region", { name: "Desactivar parque" }));
    expect(seccion.getByText(/Quien esté dentro podrá marcar la salida igual/)).toBeInTheDocument();
    await reescribir(persona, "Radio de la geocerca (metros)", "300");
    await persona.click(boton("Desactivar Parque Central"));
    expect(api.enviado(DE_CENTRAL)).toEqual([]);
    api.responder({ [LISTA]: new Promise(() => undefined) });
    await persona.click(boton("¿Seguro? Toca para desactivar Parque Central"));
    expect(await screen.findByText("Desactivaste Parque Central.")).toBeInTheDocument();
    expect(api.enviado(DE_CENTRAL)).toEqual([{ activo: false }]);
    const desactivados = within(screen.getByRole("list", { name: "Desactivados" }));
    expect(desactivados.getByRole("button", { name: /Parque Central/ })).toBeInTheDocument();
  });

  it("RN-17: reactiva un parque desactivado con lo que se haya cambiado", async () => {
    const api = superadmin({ [`PATCH /empresa/parques/${VIEJO.id}`]: exito({ ...VIEJO, radioMetros: 150, activo: true }) });
    const persona = abrir(RUTA);
    await elegir(persona, VIEJO.nombre);
    expect(screen.getByText("Está desactivado: nadie puede marcar la entrada aquí.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Desactivar parque" })).not.toBeInTheDocument();
    await reescribir(persona, "Radio de la geocerca (metros)", "150");
    await persona.click(boton("Reactivar"));
    expect(await screen.findByText("Reactivaste Parque Viejo.")).toBeInTheDocument();
    expect(api.enviado(`PATCH /empresa/parques/${VIEJO.id}`)).toEqual([{ radioMetros: 150, activo: true }]);
  });

  it("mientras guarda no se puede cambiar nada: no iría en lo que se envió", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    superadmin({ [DE_CENTRAL]: new Promise((resolver) => (responder = resolver)) });
    const persona = abrir(RUTA);
    await elegir(persona);
    await reescribir(persona, "Nombre", "Parque Central Norte");
    await persona.click(boton("Guardar cambios"));
    for (const control of [campo("Código"), campo("Latitud"), radio(), principal(), campo("Centro para habilitar")]) {
      expect(control).toBeDisabled();
    }
    for (const nombre of ["Usar mi ubicación actual", "Desactivar Sur (CC-2)", "Habilitar", "Desactivar Parque Central"]) {
      expect(boton(nombre)).toBeDisabled();
    }
    responder(exito({ ...CENTRAL, nombre: "Parque Central Norte" }));
    expect(await screen.findByText("Guardaste los cambios de Parque Central Norte.")).toBeInTheDocument();
  });

  it("si ya salió de la pantalla, el resultado no le cierra lo que abriera después", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    const api = superadmin({ [DE_CENTRAL]: new Promise((resolver) => (responder = resolver)) });
    const persona = abrir(RUTA);
    await elegir(persona);
    await persona.click(boton("Guardar cambios"));
    await persona.click(boton("Volver"));
    await elegir(persona, LAGO.nombre);
    const antes = api.enviado(LISTA).length;
    responder(exito(CENTRAL));
    await waitFor(() => expect(api.enviado(LISTA).length).toBeGreaterThan(antes));
    expect(await titulo(LAGO.nombre)).toBeInTheDocument();
  });

  it("RNF-14: si otro super admin lo cambia, lo que no se ha tocado se actualiza y lo demás se conserva", async () => {
    const api = superadmin();
    const persona = abrir(RUTA);
    await elegir(persona);
    await reescribir(persona, "Radio de la geocerca (metros)", "150");
    const otro = { ...CENTRAL, latitud: 14.7, radioMetros: 300, centros: [...CENTRAL.centros, habilitado(DIRECCION)] };
    api.responder({ [LISTA]: exito([otro, LAGO, VIEJO]) });
    canalAbierto().avisar({ tema: "parques", propio: false });
    await waitFor(() => expect(campo("Latitud")).toHaveValue(14.7));
    expect(radio()).toHaveValue(150);
    expect(seccionCentros().getByText("Dirección (CC-0)")).toBeInTheDocument();
  });
});

describe("C6: centros de costo de un parque", () => {
  it("el principal no se toca desde aquí", async () => {
    superadmin();
    const persona = abrir(RUTA);
    await elegir(persona);
    const seccion = seccionCentros();
    expect(seccion.getByText("La gente de estos centros puede marcar en este parque e imputarle horas extras.")).toBeInTheDocument();
    const fila = within(seccion.getByText("Norte (CC-1)").closest("li") as HTMLElement);
    expect(fila.getByText("Principal")).toBeInTheDocument();
    expect(fila.getByText("El principal se cambia arriba, en los datos del parque.")).toBeInTheDocument();
    expect(fila.queryByRole("button")).not.toBeInTheDocument();
  });

  it("habilita otro centro y lo enseña al momento, sin esperar a que se vuelva a cargar la lista", async () => {
    const conDireccion = { ...CENTRAL, centros: [...CENTRAL.centros, habilitado(DIRECCION)] };
    const api = superadmin({ [centroDe(CENTRAL, DIRECCION)]: exito(conDireccion) });
    const persona = abrir(RUTA);
    await elegir(persona);
    const paraHabilitar = seccionCentros().getByLabelText("Centro para habilitar");
    // Los que ya están en la lista se activan o desactivan desde ella.
    expect(within(paraHabilitar).getAllByRole("option").map((opcion) => opcion.textContent)).toEqual([
      "Elige un centro",
      "Dirección (CC-0)",
    ]);
    await persona.selectOptions(paraHabilitar, DIRECCION.id);
    api.responder({ [LISTA]: new Promise(() => undefined) });
    await persona.click(boton("Habilitar"));
    expect(await screen.findByRole("button", { name: "Desactivar Dirección (CC-0)" })).toBeInTheDocument();
    expect(api.enviado(centroDe(CENTRAL, DIRECCION))).toEqual([{ activo: true }]);
    expect(paraHabilitar).toHaveValue("");
    expect(within(paraHabilitar).queryByRole("option", { name: /Dirección/ })).not.toBeInTheDocument();
  });

  it("desactiva un adicional y lo vuelve a activar", async () => {
    const sinSur = { ...CENTRAL, centros: [habilitado(NORTE, true), habilitado(SUR, false, false)] };
    const api = superadmin({ [centroDe(CENTRAL, SUR)]: exito(sinSur) });
    const persona = abrir(RUTA);
    await elegir(persona);
    api.responder({ [LISTA]: new Promise(() => undefined) });
    // Quitarlo deja sin acceso a toda su gente: pide un segundo toque. Volver a activarlo, no.
    await persona.click(boton("Desactivar Sur (CC-2)"));
    expect(api.enviado(centroDe(CENTRAL, SUR))).toEqual([]);
    await persona.click(boton("¿Seguro? Toca para desactivar Sur (CC-2)"));
    const fila = within((await seccionCentros().findByText("desactivado")).closest("li") as HTMLElement);
    expect(fila.getByText("Sur (CC-2)")).toBeInTheDocument();
    api.responder({ [centroDe(CENTRAL, SUR)]: exito(CENTRAL) });
    await persona.click(fila.getByRole("button", { name: "Activar Sur (CC-2)" }));
    expect(await screen.findByRole("button", { name: "Desactivar Sur (CC-2)" })).toBeInTheDocument();
    expect(api.enviado(centroDe(CENTRAL, SUR))).toEqual([{ activo: false }, { activo: true }]);
  });

  it("RN-06: si falla, lo dice en su sección y no en los datos del parque, y al revés", async () => {
    const api = superadmin({ [centroDe(CENTRAL, SUR)]: fallo("CENTRO_PRINCIPAL"), [DE_CENTRAL]: fallo("ERROR_INTERNO") });
    const persona = abrir(RUTA);
    await elegir(persona);
    await persona.click(boton("Desactivar Sur (CC-2)"));
    await persona.click(boton("¿Seguro? Toca para desactivar Sur (CC-2)"));
    expect(await seccionCentros().findByRole("alert")).toHaveTextContent("El centro principal no se desactiva.");
    expect(within(formulario()).queryByRole("alert")).not.toBeInTheDocument();
    await persona.click(boton("Guardar cambios"));
    expect(await within(formulario()).findByRole("alert")).toBeInTheDocument();
    expect(seccionCentros().queryByRole("alert")).not.toBeInTheDocument();
    expect(api.enviado(DE_CENTRAL)).toEqual([{}]);
  });

  it("si ya están todos los centros de la empresa, lo dice en vez de ofrecer un selector vacío", async () => {
    superadmin();
    const persona = abrir(RUTA);
    await elegir(persona, LAGO.nombre);
    const seccion = seccionCentros();
    expect(await seccion.findByText("Todos los centros de la empresa ya están en la lista.")).toBeInTheDocument();
    expect(seccion.queryByLabelText("Centro para habilitar")).not.toBeInTheDocument();
    expect(seccion.queryByRole("button", { name: "Habilitar" })).not.toBeInTheDocument();
  });

  it("mientras cambia un centro, tampoco se puede tocar lo demás", async () => {
    let responder: (cuerpo: unknown) => void = () => undefined;
    const api = superadmin({ [centroDe(CENTRAL, SUR)]: new Promise((resolver) => (responder = resolver)) });
    const persona = abrir(RUTA);
    await elegir(persona);
    api.responder({ [LISTA]: new Promise(() => undefined) });
    await persona.click(boton("Desactivar Sur (CC-2)"));
    await persona.click(boton("¿Seguro? Toca para desactivar Sur (CC-2)"));
    expect(campo("Nombre")).toBeDisabled();
    expect(boton("Desactivar Sur (CC-2)")).toBeDisabled();
    responder(exito({ ...CENTRAL, centros: [habilitado(NORTE, true), habilitado(SUR, false, false)] }));
    expect(await screen.findByRole("button", { name: "Activar Sur (CC-2)" })).toBeEnabled();
    expect(campo("Nombre")).toBeEnabled();
  });
});
