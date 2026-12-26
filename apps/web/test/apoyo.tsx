import { CODIGOS_ERROR, type CodigoError } from "@carrousel/esquemas";
import { act, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useEffect } from "react";
import { MemoryRouter, type NavigateFunction, useLocation, useNavigate } from "react-router";
import { vi } from "vitest";
import { App } from "../src/presentacion/App.js";
import { Proveedores } from "../src/presentacion/Proveedores.js";

export const TOKEN = "t".repeat(43);
export const CONTRASENA = "una-clave-larga-1";

export const exito = (datos: unknown): unknown => ({ ok: true, datos });
export const fallo = (codigo: CodigoError): unknown => ({ ok: false, error: { codigo, mensaje: CODIGOS_ERROR[codigo] } });

/** Respuestas de quien ha entrado con ese rol. */
export const sesionDe = (rol: "empleado" | "admin" | "superadmin"): Record<string, unknown> => ({
  "GET /auth/estado": exito({ estado: "activo", rol }),
  "GET /yo": exito({ ...PERFIL, rol }),
});
export const estado = (nombre: string): unknown => exito(nombre === "activo" ? { estado: nombre, rol: "empleado" } : { estado: nombre });

export const PERFIL = {
  id: "5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f1a11",
  email: "ana@ejemplo.test",
  nombreCompleto: "Ana López",
  rol: "empleado",
  empresa: { id: "5b0a7f3e-6f0d-4c57-9d39-0d5f3c1f1a12", nombre: "Parques del Sur", zonaHoraria: "America/Guatemala" },
  tieneRevisor: true,
};

type Respuestas = Record<string, unknown>;

/**
 * Sustituye a la API. Cada clave es "MÉTODO /ruta" y vale lo que responde; se
 * puede cambiar a mitad de la prueba. Pedir algo no previsto es un error.
 */
export function simularApi(iniciales: Respuestas) {
  const respuestas: Respuestas = {
    "GET /auth/google/disponible": exito({ disponible: false }),
    "GET /jornadas/resumen": exito({ minutos: { hoy: 0, semana: 0, mes: 0 }, actual: null, ultimas: [] }),
    "GET /jornadas/detectadas": exito([]),
    "GET /horario": exito([]),
    // El menú del admin cuenta lo que espera en cada bandeja.
    "GET /altas": exito([]),
    "GET /solicitudes/pendientes": exito([]),
    ...iniciales,
  };
  const peticiones: { ruta: string; cuerpo: unknown }[] = [];
  vi.stubGlobal("fetch", (url: string, { method, body }: { method: string; body?: string }) => {
    const ruta = `${method} ${url.replace(/^\/api/, "")}`;
    peticiones.push({ ruta, cuerpo: body === undefined ? undefined : JSON.parse(body) });
    if (!(ruta in respuestas)) {
      throw new Error(`petición no prevista: ${ruta}`);
    }
    const respuesta = respuestas[ruta];
    // Una promesa deja la petición en vuelo hasta que la prueba la resuelva.
    if (respuesta instanceof Promise) {
      return respuesta.then((cuerpo) => Response.json(cuerpo));
    }
    // Un Error simula que se corta la red.
    return respuesta instanceof Error ? Promise.reject(respuesta) : Promise.resolve(Response.json(respuesta));
  });
  return {
    responder: (cambios: Respuestas) => Object.assign(respuestas, cambios),
    enviado: (ruta: string) => peticiones.filter((p) => p.ruta === ruta).map((p) => p.cuerpo),
  };
}

const navegacion: { actual: NavigateFunction | null } = { actual: null };

/** Llega otro enlace con la app ya abierta. */
export const llegarA = (url: string): Promise<void> => act(async () => void (await navegacion.actual?.(url)));

function Ubicacion() {
  const navegar = useNavigate();
  useEffect(() => {
    navegacion.actual = navegar;
  }, [navegar]);
  const { pathname, hash } = useLocation();
  return <span data-testid="url">{`${pathname}${hash}`}</span>;
}

export function abrir(url = "/") {
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[url]}>
        <Proveedores>
          <App />
          <Ubicacion />
        </Proveedores>
      </MemoryRouter>
    </StrictMode>,
  );
  return userEvent.setup();
}
