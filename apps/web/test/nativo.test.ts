import { afterEach, describe, expect, it, vi } from "vitest";
import { aplicarTema, type Tema } from "../src/datos/tema.js";

afterEach(() => vi.unstubAllGlobals());

describe("tema dentro de la APK", () => {
  it.each<[Tema, string]>([
    ["oscuro", "DARK"],
    ["claro", "LIGHT"],
    ["automatico", "DEFAULT"],
  ])("RNF-17: con el tema %s, las barras del teléfono y su fondo lo siguen", (tema, style) => {
    const nativePromise = vi.fn(() => Promise.resolve());
    vi.stubGlobal("Capacitor", { nativePromise });

    aplicarTema(tema);

    expect(nativePromise).toHaveBeenCalledWith("SystemBars", "setStyle", { style });
    expect(nativePromise).toHaveBeenCalledWith("Fondo", "fijar", { tema });
  });

  it("en un navegador solo cambia la página", () => {
    aplicarTema("oscuro");

    expect(document.documentElement.dataset["tema"]).toBe("oscuro");
  });

  it("si una APK antigua no sabe hacerlo, el tema se aplica igual y sin errores sueltos", async () => {
    const sueltos = vi.fn();
    process.on("unhandledRejection", sueltos);
    vi.stubGlobal("Capacitor", { nativePromise: () => Promise.reject(new Error("no implementado")) });

    aplicarTema("claro");
    await new Promise((seguir) => setTimeout(seguir, 0));
    process.off("unhandledRejection", sueltos);

    expect(sueltos).not.toHaveBeenCalled();
    expect(document.documentElement.dataset["tema"]).toBe("claro");
  });
});
