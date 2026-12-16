import { describe, expect, it } from "vitest";
import { decidirAcceso, type PerfilVigente, type SesionValida } from "../src/autenticacion/decidir-acceso.js";

const perfil: PerfilVigente = {
  usuarioId: "u1",
  empresaId: "e1",
  rol: "admin",
  centroCostoId: "c1",
};

const sesion: SesionValida = {
  usuarioId: "u1",
  empresaId: "e1",
  rol: "admin",
  centroCostoId: "c1",
};

describe("decidirAcceso (doc 03, «Cómo se decide un permiso»)", () => {
  it("permite cuando la sesión coincide con el perfil vigente", () => {
    expect(decidirAcceso({ sesion, estado: "activo", perfil })).toEqual({
      tipo: "permitir",
      usuario: { id: "u1", empresaId: "e1", rol: "admin", centroCostoId: "c1" },
    });
  });

  it.each([
    ["el rol", { rol: "empleado" as const }],
    ["la empresa", { empresaId: "e2" }],
    ["el centro", { centroCostoId: "c2" }],
  ])("RP-03: deniega y revoca la sesión si cambió %s", (_campo, cambio) => {
    expect(decidirAcceso({ sesion, estado: "activo", perfil: { ...perfil, ...cambio } })).toEqual({
      tipo: "denegar",
      estadoHttp: 401,
      codigo: "SESION_OBSOLETA",
      revocarSesion: true,
    });
  });

  it("A4/A5: una cuenta sin perfil no entra a rutas que exigen perfil", () => {
    expect(decidirAcceso({ sesion, estado: "sin_perfil", perfil: null })).toMatchObject({
      tipo: "denegar",
      estadoHttp: 403,
      codigo: "SIN_PERFIL",
      revocarSesion: false,
    });
  });

  it.each(["perfil_inactivo", "empresa_inactiva"] as const)("RP-02 / RN-03: %s → acceso bloqueado", (estado) => {
    expect(decidirAcceso({ sesion, estado, perfil: null })).toMatchObject({
      tipo: "denegar",
      estadoHttp: 403,
      codigo: "ACCESO_BLOQUEADO",
    });
  });

  it("RP-01: ante datos incompletos se deniega", () => {
    expect(decidirAcceso({ sesion, estado: "activo", perfil: null })).toMatchObject({
      tipo: "denegar",
      codigo: "ACCESO_BLOQUEADO",
    });
    expect(decidirAcceso({ sesion, estado: "sin_sesion", perfil })).toMatchObject({
      tipo: "denegar",
      estadoHttp: 401,
      codigo: "SESION_INVALIDA",
    });
  });

  it("RP-01: deniega si el perfil vigente es de otra persona", () => {
    expect(decidirAcceso({ sesion, estado: "activo", perfil: { ...perfil, usuarioId: "otro" } })).toMatchObject({
      tipo: "denegar",
      codigo: "SESION_OBSOLETA",
    });
  });
});
