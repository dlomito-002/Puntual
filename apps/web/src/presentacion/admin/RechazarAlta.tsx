import { MOTIVO_RECHAZO_MAXIMO } from "@carrousel/esquemas";
import { useState } from "react";
import { rechazarAlta } from "../../datos/admin.js";
import { ConEtiqueta } from "../componentes/ConEtiqueta.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { DatosAlta, type PropiedadesResolver } from "./DatosAlta.js";
import { useResolverAlta } from "./useResolverAlta.js";

export function RechazarAlta({ alta, alTerminar, alVolver }: PropiedadesResolver) {
  const [motivo, setMotivo] = useState("");
  const { enviar, enviando, error } = useResolverAlta(alta, rechazarAlta);
  const rechazar = (): void => enviar(motivo, () => alTerminar(`Rechazaste la solicitud de ${alta.nombre}.`));
  return (
    <>
      <Titulo>Rechazar alta</Titulo>
      <DatosAlta alta={alta} />
      <Formulario boton="Rechazar" enviando={enviando} error={error} alEnviar={rechazar}>
        <ConEtiqueta etiqueta="Motivo" ayuda={`${alta.nombre} lo verá y podrá corregir su solicitud.`}>
          {(enlace) => (
            <textarea
              {...enlace}
              required
              rows={4}
              maxLength={MOTIVO_RECHAZO_MAXIMO}
              value={motivo}
              onChange={({ target }) => {
                // `required` acepta un texto hecho solo de espacios.
                target.setCustomValidity(target.value !== "" && target.value.trim() === "" ? "Escribe el motivo." : "");
                setMotivo(target.value);
              }}
            />
          )}
        </ConEtiqueta>
      </Formulario>
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}
