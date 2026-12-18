import { CONTRASENA_MAXIMA, CONTRASENA_MINIMA } from "@carrousel/esquemas";
import { Campo } from "./Campo.js";

interface Propiedades {
  etiqueta?: string;
  valor: string;
  alCambiar: (valor: string) => void;
}

export const CampoContrasenaNueva = ({ etiqueta = "Contraseña", valor, alCambiar }: Propiedades) => (
  <Campo
    etiqueta={etiqueta}
    ayuda={`Al menos ${CONTRASENA_MINIMA} caracteres.`}
    type="password"
    autoComplete="new-password"
    // Y no minLength: el navegador solo lo comprueba en lo tecleado, no en lo que rellena un gestor.
    pattern={`.{${CONTRASENA_MINIMA},}`}
    title={`Al menos ${CONTRASENA_MINIMA} caracteres`}
    maxLength={CONTRASENA_MAXIMA}
    valor={valor}
    alCambiar={alCambiar}
  />
);
