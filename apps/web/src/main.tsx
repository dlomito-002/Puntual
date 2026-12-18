import "./datos/zod-sin-eval.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { aplicarTema, leerTema } from "./datos/tema.js";
import { App } from "./presentacion/App.js";
import { Proveedores } from "./presentacion/Proveedores.js";
import "./presentacion/estilos.css";

// Antes de pintar, para que no parpadee.
aplicarTema(leerTema());

const raiz = document.getElementById("raiz");
if (!raiz) {
  throw new Error("falta #raiz en index.html");
}
createRoot(raiz).render(
  <StrictMode>
    <BrowserRouter>
      <Proveedores>
        <App />
      </Proveedores>
    </BrowserRouter>
  </StrictMode>,
);
