import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { canalAbierto } from "./canal-simulado.js";
import { abrir, CONTRASENA, estado, exito, fallo, llegarA, PERFIL, simularApi, TOKEN } from "./apoyo.js";

const titulo = (nombre: string) => screen.findByRole("heading", { level: 1, name: nombre });
const boton = (nombre: string) => screen.getByRole("button", { name: nombre });
const url = () => screen.getByTestId("url").textContent;

describe("A5: enrutado inicial", () => {
  it.each([
    ["sin_sesion", "Iniciar sesión"],
    ["sin_perfil", "Únete a tu empresa"],
    ["perfil_inactivo", "Acceso bloqueado"],
    ["empresa_inactiva", "Acceso bloqueado"],
    ["activo", "Inicio"],
  ])("con estado %s muestra «%s», pida la ruta que pida", async (situacion, esperado) => {
    simularApi({
      "GET /auth/estado": estado(situacion),
      "GET /auth/alta": exito({ email: "ana@ejemplo.test", emailVerificado: true, solicitud: null }),
      "GET /yo": exito(PERFIL),
    });
    abrir("/una/ruta/cualquiera");
    expect(await titulo(esperado)).toBeInTheDocument();
  });

  it.each([
    ["perfil_inactivo", /Tu perfil está desactivado/],
    ["empresa_inactiva", /El acceso de tu empresa está desactivado/],
  ])("con %s explica el motivo", async (situacion, motivo) => {
    simularApi({ "GET /auth/estado": estado(situacion) });
    abrir();
    expect(await screen.findByText(motivo)).toBeInTheDocument();
  });

  it("si la API falla, lo dice y permite reintentar", async () => {
    const api = simularApi({ "GET /auth/estado": fallo("ERROR_INTERNO") });
    const persona = abrir();
    expect(await screen.findByRole("alert")).toHaveTextContent("Ocurrió un error inesperado");
    api.responder({ "GET /auth/estado": estado("sin_sesion") });
    await persona.click(boton("Reintentar"));
    expect(await titulo("Iniciar sesión")).toBeInTheDocument();
  });

  it("RNF-03: si los permisos cambian durante el uso, vuelve al acceso", async () => {
    const api = simularApi({ "GET /auth/estado": estado("activo"), "GET /yo": exito(PERFIL) });
    const persona = abrir();
    await screen.findByText(/Ana López/);
    api.responder({ "GET /yo": fallo("SESION_OBSOLETA"), "GET /auth/estado": estado("sin_sesion") });
    await persona.click(screen.getByRole("link", { name: "Perfil" }));
    expect(await titulo("Iniciar sesión")).toBeInTheDocument();
  });
});

describe("A1: iniciar sesión", () => {
  async function entrar(persona: ReturnType<typeof abrir>) {
    await persona.type(await screen.findByLabelText("Correo"), "ana@ejemplo.test");
    await persona.type(screen.getByLabelText("Contraseña"), CONTRASENA);
    await persona.click(boton("Entrar"));
  }

  it("con credenciales válidas entra", async () => {
    const api = simularApi({ "GET /auth/estado": estado("sin_sesion"), "POST /auth/login": estado("activo"), "GET /yo": exito(PERFIL) });
    await entrar(abrir());
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(await screen.findByText("Hola, Ana López.")).toBeInTheDocument();
    expect(api.enviado("POST /auth/login")).toEqual([{ email: "ana@ejemplo.test", contrasena: CONTRASENA }]);
  });

  it("con credenciales inválidas muestra el mensaje del servidor", async () => {
    simularApi({ "GET /auth/estado": estado("sin_sesion"), "POST /auth/login": fallo("CREDENCIALES_INVALIDAS") });
    await entrar(abrir());
    expect(await screen.findByRole("alert")).toHaveTextContent("El correo o la contraseña no son correctos.");
  });

  it("ofrece Google solo si está disponible", async () => {
    simularApi({ "GET /auth/estado": estado("sin_sesion"), "GET /auth/google/disponible": exito({ disponible: true }) });
    abrir();
    expect(await screen.findByRole("link", { name: "Entrar con Google" })).toHaveAttribute("href", "/api/auth/google");
  });

  it("sin Google configurado no muestra el botón", async () => {
    const api = simularApi({ "GET /auth/estado": estado("sin_sesion") });
    abrir();
    await titulo("Iniciar sesión");
    await waitFor(() => expect(api.enviado("GET /auth/google/disponible")).toHaveLength(1));
    expect(screen.queryByRole("link", { name: "Entrar con Google" })).not.toBeInTheDocument();
  });

  it.each([
    ["CREDENCIALES_INVALIDAS", "No se pudo entrar con Google. Inténtalo de nuevo."],
    ["GOOGLE_CANCELADO", "Cancelaste el acceso con Google."],
    ["Llama al 555 para recuperar tu cuenta", "No se pudo entrar con Google. Inténtalo de nuevo."],
    ["constructor", "No se pudo entrar con Google. Inténtalo de nuevo."],
  ])("al volver de Google con #error=%s solo muestra textos propios", async (codigo, mensaje) => {
    simularApi({ "GET /auth/estado": estado("sin_sesion") });
    abrir(`/acceso#error=${codigo}`);
    expect(await screen.findByRole("alert")).toHaveTextContent(mensaje);
  });

  it("al cerrar sesión no queda nada de la persona anterior", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("activo"),
      "GET /yo": exito(PERFIL),
      "POST /auth/logout": exito({ cerrada: true }),
      "POST /auth/login": estado("activo"),
    });
    const persona = abrir("/perfil");
    await screen.findByText("Ana López");
    await persona.click(boton("Cerrar sesión"));
    await titulo("Iniciar sesión");
    // La siguiente persona entra y su perfil no llega: no debe verse el de Ana.
    api.responder({ "GET /yo": fallo("ERROR_INTERNO") });
    await entrar(persona);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/Ana López/)).not.toBeInTheDocument();
  });
});

describe("A2: crear cuenta", () => {
  it("crea la cuenta y pasa a confirmar el correo", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("sin_sesion"),
      "POST /auth/registro": estado("sin_perfil"),
      "GET /auth/alta": exito({ email: "ana@ejemplo.test", emailVerificado: false, solicitud: null }),
    });
    const persona = abrir("/registro");
    await persona.type(await screen.findByLabelText("Nombre completo"), "Ana");
    await persona.type(screen.getByLabelText("Correo"), "ana@ejemplo.test");
    await persona.type(screen.getByLabelText("Contraseña"), "corta");
    await persona.click(boton("Crear cuenta"));
    expect(api.enviado("POST /auth/registro")).toEqual([]);

    await persona.clear(screen.getByLabelText("Contraseña"));
    await persona.type(screen.getByLabelText("Contraseña"), CONTRASENA);
    await persona.click(boton("Crear cuenta"));
    expect(await screen.findByText(/confirma tu correo/)).toBeInTheDocument();
    expect(api.enviado("POST /auth/registro")).toEqual([{ nombre: "Ana", email: "ana@ejemplo.test", contrasena: CONTRASENA }]);
  });
});

describe("A3: recuperar la contraseña", () => {
  it("el aviso no revela si la cuenta existe", async () => {
    simularApi({ "GET /auth/estado": estado("sin_sesion"), "POST /auth/recuperacion": exito({ enviado: true }) });
    const persona = abrir("/recuperar");
    await persona.type(await screen.findByLabelText("Correo"), "ana@ejemplo.test");
    await persona.click(boton("Enviar enlace"));
    expect(await screen.findByRole("status")).toHaveTextContent("Si ana@ejemplo.test tiene una cuenta");
  });

  it("el enlace borra el token de la URL, fija la contraseña y lleva al acceso", async () => {
    const api = simularApi({ "GET /auth/estado": estado("sin_sesion"), "POST /auth/recuperacion/confirmar": exito({ restablecida: true }) });
    const persona = abrir(`/restablecer-contrasena#token=${TOKEN}`);
    await waitFor(() => expect(url()).toBe("/restablecer-contrasena"));
    await persona.type(screen.getByLabelText("Contraseña nueva"), CONTRASENA);
    await persona.click(boton("Guardar contraseña"));
    expect(await titulo("Iniciar sesión")).toBeInTheDocument();
    expect(screen.getByText("Contraseña cambiada. Entra con la nueva.")).toBeInTheDocument();
    expect(api.enviado("POST /auth/recuperacion/confirmar")).toEqual([{ token: TOKEN, contrasena: CONTRASENA }]);
  });

  it("otro enlace sobre la misma pantalla empieza de cero, sin el error del anterior", async () => {
    simularApi({ "GET /auth/estado": estado("sin_sesion"), "POST /auth/recuperacion/confirmar": fallo("ENLACE_INVALIDO") });
    const persona = abrir(`/restablecer-contrasena#token=${TOKEN}`);
    await persona.type(screen.getByLabelText("Contraseña nueva"), CONTRASENA);
    await persona.click(boton("Guardar contraseña"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    await llegarA(`/restablecer-contrasena#token=${"n".repeat(43)}`);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Contraseña nueva")).toHaveValue("");
  });

  it("un enlace cortado se explica", async () => {
    simularApi({});
    abrir("/restablecer-contrasena#token=abc");
    expect(await screen.findByRole("alert")).toHaveTextContent("El enlace está incompleto");
  });
});

describe("A4: confirmar el correo", () => {
  const MI_ALTA = { email: "ana@ejemplo.test", emailVerificado: false, solicitud: null };

  it("conserva el enlace mientras se inicia sesión, muestra la cuenta y confirma solo con un clic", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("sin_sesion"),
      "POST /auth/login": estado("sin_perfil"),
      "GET /auth/alta": exito(MI_ALTA),
      "POST /auth/correo/confirmar": exito({ confirmado: true }),
    });
    const persona = abrir(`/confirmar-correo#token=${TOKEN}`);
    expect(await screen.findByText(/Entra con la cuenta que creaste/)).toBeInTheDocument();
    expect(url()).toBe("/acceso");
    await persona.type(screen.getByLabelText("Correo"), "ana@ejemplo.test");
    await persona.type(screen.getByLabelText("Contraseña"), CONTRASENA);
    api.responder({ "GET /auth/estado": estado("sin_perfil") });
    await persona.click(boton("Entrar"));

    expect(await screen.findByText("ana@ejemplo.test")).toBeInTheDocument();
    expect(api.enviado("POST /auth/correo/confirmar")).toEqual([]);
    api.responder({ "GET /auth/alta": exito({ ...MI_ALTA, emailVerificado: true }) });
    await persona.click(boton("Confirmar correo"));
    expect(await screen.findByLabelText("Código de empresa")).toBeInTheDocument();
    expect(api.enviado("POST /auth/correo/confirmar")).toEqual([{ token: TOKEN }]);
    expect(sessionStorage).toHaveLength(0);
  });

  it("con la sesión ya abierta, borra el token de la URL", async () => {
    simularApi({ "GET /auth/estado": estado("sin_perfil"), "GET /auth/alta": exito(MI_ALTA) });
    abrir(`/confirmar-correo#token=${TOKEN}`);
    expect(await titulo("Confirma tu correo")).toBeInTheDocument();
    await waitFor(() => expect(url()).toBe("/confirmar-correo"));
  });

  it("si ya estaba confirmado, lo dice y deja seguir", async () => {
    simularApi({ "GET /auth/estado": estado("sin_perfil"), "GET /auth/alta": exito({ ...MI_ALTA, emailVerificado: true }) });
    const persona = abrir(`/confirmar-correo#token=${TOKEN}`);
    expect(await screen.findByText("ana@ejemplo.test ya está confirmado.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirmar correo" })).not.toBeInTheDocument();
    await persona.click(boton("Continuar"));
    expect(await titulo("Únete a tu empresa")).toBeInTheDocument();
  });

  it("sobrevive a una recarga (por ejemplo, al volver de Google)", async () => {
    sessionStorage.setItem("carrousel.confirmar-correo", TOKEN);
    simularApi({ "GET /auth/estado": estado("sin_perfil"), "GET /auth/alta": exito(MI_ALTA) });
    const persona = abrir("/");
    expect(await titulo("Confirma tu correo")).toBeInTheDocument();
    await persona.click(boton("Ahora no"));
    expect(await titulo("Únete a tu empresa")).toBeInTheDocument();
  });

  it("permite pedir otro enlace", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("sin_perfil"),
      "GET /auth/alta": exito(MI_ALTA),
      "POST /auth/correo/enlace": fallo("DEMASIADAS_SOLICITUDES"),
    });
    const persona = abrir();
    await persona.click(await screen.findByRole("button", { name: "Enviar otro enlace" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Demasiados intentos");
    api.responder({ "POST /auth/correo/enlace": exito({ estado: "enviado" }) });
    await persona.click(boton("Enviar otro enlace"));
    expect(await screen.findByText(/Enlace enviado/)).toBeInTheDocument();
    api.responder({
      "POST /auth/correo/enlace": exito({ estado: "ya_confirmado" }),
      "GET /auth/alta": exito({ ...MI_ALTA, emailVerificado: true }),
    });
    await persona.click(boton("Enviar otro enlace"));
    expect(await screen.findByLabelText("Código de empresa")).toBeInTheDocument();
  });
});

describe("A4: solicitar el alta", () => {
  const solicitud = (cambios: object) => ({
    id: PERFIL.id,
    estado: "pendiente",
    nombre: "Ana",
    puesto: "Especialista",
    motivoRechazo: null,
    creadaEn: "2026-12-17T15:00:00.000Z",
    ...cambios,
  });
  const miAlta = (cambios: object | null) =>
    exito({ email: "ana@ejemplo.test", emailVerificado: true, solicitud: cambios && solicitud(cambios) });

  it("envía el puesto libre y queda pendiente", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("sin_perfil"),
      "GET /auth/alta": miAlta(null),
      "POST /auth/alta": exito(solicitud({ puesto: "Jardinero" })),
    });
    const persona = abrir();
    await persona.type(await screen.findByLabelText("Código de empresa"), "SUR-1");
    await persona.type(screen.getByLabelText("Nombre completo"), "Ana");
    await persona.click(screen.getByRole("radio", { name: "Otro" }));
    await persona.type(screen.getByLabelText("¿Cuál es tu puesto?"), "Jardinero");
    api.responder({ "GET /auth/alta": miAlta({ puesto: "Jardinero" }) });
    await persona.click(boton("Enviar solicitud"));
    expect(await screen.findByText(/está pendiente/)).toBeInTheDocument();
    expect(screen.getByText("Jardinero")).toBeInTheDocument();
    expect(api.enviado("POST /auth/alta")).toEqual([{ codigoEmpresa: "SUR-1", nombre: "Ana", puesto: "Jardinero" }]);
  });

  describe("mientras espera", () => {
    it("CA: al aprobarla, entra sola con el perfil cargado", async () => {
      const api = simularApi({ "GET /auth/estado": estado("sin_perfil"), "GET /auth/alta": miAlta({}), "GET /yo": exito(PERFIL) });
      abrir();
      await screen.findByText(/está pendiente/);
      api.responder({ "GET /auth/estado": estado("activo") });
      canalAbierto().avisar({ tema: "altas", propio: true });
      expect(await titulo("Inicio")).toBeInTheDocument();
    });

    it("si la aprueban justo antes de que se abra el canal, entra igual", async () => {
      const api = simularApi({ "GET /auth/estado": estado("sin_perfil"), "GET /auth/alta": miAlta({}), "GET /yo": exito(PERFIL) });
      abrir();
      await screen.findByText(/está pendiente/);
      api.responder({ "GET /auth/estado": estado("activo") });
      canalAbierto().conectar();
      expect(await titulo("Inicio")).toBeInTheDocument();
    });

    it("al rechazarla, aparece el motivo sin recargar", async () => {
      const api = simularApi({ "GET /auth/estado": estado("sin_perfil"), "GET /auth/alta": miAlta({}) });
      abrir();
      await screen.findByText(/está pendiente/);
      api.responder({ "GET /auth/alta": miAlta({ estado: "rechazado", motivoRechazo: "Código de otra empresa" }) });
      canalAbierto().avisar({ tema: "altas", propio: true });
      expect(await screen.findByRole("alert")).toHaveTextContent("Código de otra empresa");
    });
  });

  it("si la rechazan muestra el motivo y conserva lo escrito", async () => {
    simularApi({
      "GET /auth/estado": estado("sin_perfil"),
      "GET /auth/alta": miAlta({ estado: "rechazado", motivoRechazo: "El nombre no coincide", puesto: "Jardinero" }),
    });
    abrir();
    expect(await screen.findByRole("alert")).toHaveTextContent("El nombre no coincide");
    expect(screen.getByLabelText("Nombre completo")).toHaveValue("Ana");
    expect(screen.getByLabelText("¿Cuál es tu puesto?")).toHaveValue("Jardinero");
  });

  it("permite corregir una pendiente", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("sin_perfil"),
      "GET /auth/alta": miAlta({}),
      "POST /auth/alta": exito(solicitud({})),
    });
    const persona = abrir();
    await persona.click(await screen.findByRole("button", { name: "Corregir la solicitud" }));
    await persona.type(screen.getByLabelText("Código de empresa"), "SUR-1");
    await persona.click(boton("Enviar solicitud"));
    expect(await screen.findByText(/está pendiente/)).toBeInTheDocument();
    expect(api.enviado("POST /auth/alta")).toHaveLength(1);
  });
});

describe("C3: aceptar una invitación", () => {
  const INVITACION = { empresa: "Parques del Sur", email: "ana@ejemplo.test", nombre: "Ana", rol: "empleado", requiereContrasena: true };

  it("con cuenta nueva pide contraseña y entra", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("sin_sesion"),
      "POST /auth/invitacion/consultar": exito(INVITACION),
      "POST /auth/invitacion/aceptar": estado("activo"),
      "GET /yo": exito(PERFIL),
    });
    const persona = abrir(`/invitacion#token=${TOKEN}`);
    await persona.type(await screen.findByLabelText("Elige una contraseña"), CONTRASENA);
    expect(url()).toBe("/invitacion");
    api.responder({ "GET /auth/estado": estado("activo") });
    await persona.click(boton("Aceptar invitación"));
    expect(await titulo("Inicio")).toBeInTheDocument();
    expect(api.enviado("POST /auth/invitacion/aceptar")).toEqual([{ token: TOKEN, contrasena: CONTRASENA }]);
  });

  it.each([
    ["empleado", "empleado"],
    ["admin", "administrador"],
    ["superadmin", "super administrador"],
  ])("a quien invitan como %s le dice que será %s", async (rol, nombre) => {
    simularApi({ "POST /auth/invitacion/consultar": exito({ ...INVITACION, rol }) });
    abrir(`/invitacion#token=${TOKEN}`);
    expect(await screen.findByText(/te invitó como/)).toHaveTextContent(`te invitó como ${nombre}. Entrarás`);
  });

  it("con el correo ya verificado no pide contraseña", async () => {
    const api = simularApi({
      "GET /auth/estado": estado("sin_sesion"),
      "POST /auth/invitacion/consultar": exito({ ...INVITACION, requiereContrasena: false, rol: "admin" }),
      "POST /auth/invitacion/aceptar": fallo("ENLACE_INVALIDO"),
    });
    const persona = abrir(`/invitacion#token=${TOKEN}`);
    await persona.click(await screen.findByRole("button", { name: "Aceptar invitación" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("El enlace no es válido o caducó");
    expect(api.enviado("POST /auth/invitacion/aceptar")).toEqual([{ token: TOKEN }]);
  });

  it("caducada o cortada, lo explica", async () => {
    simularApi({ "POST /auth/invitacion/consultar": fallo("ENLACE_INVALIDO") });
    abrir(`/invitacion#token=${TOKEN}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("no es válido o caducó");
  });

  it("sin token, lo explica", async () => {
    simularApi({});
    abrir("/invitacion");
    expect(await screen.findByRole("alert")).toHaveTextContent("El enlace está incompleto");
  });
});
