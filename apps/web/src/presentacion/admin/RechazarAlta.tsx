import { MOTIVO_RECHAZO_MAXIMO } from "@carrousel/esquemas";
import { useState } from "react";
import { rechazarAlta } from "../../datos/admin.js";
import { AreaTexto } from "../componentes/AreaTexto.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { CLAVE_ALTAS } from "./consultas.js";
import { DatosAlta, type PropiedadesResolver } from "./DatosAlta.js";
import { useResolver } from "./useResolver.js";

export function RechazarAlta({ alta, alTerminar, alVolver }: PropiedadesResolver) {
  const [motivo, setMotivo] = useState("");
  const { enviar, enviando, error } = useResolver(CLAVE_ALTAS, alta.id, rechazarAlta);
  const rechazar = (): void => enviar(motivo, () => alTerminar(`Rechazaste la solicitud de ${alta.nombre}.`));
  return (
    <>
      <Titulo>Rechazar alta</Titulo>
      <DatosAlta alta={alta} />
      <Formulario boton="Rechazar" enviando={enviando} error={error} alEnviar={rechazar}>
        <AreaTexto
          etiqueta="Motivo"
          ayuda={`${alta.nombre} lo verá y podrá corregir su solicitud.`}
          required
          maxLength={MOTIVO_RECHAZO_MAXIMO}
          comprobar={(texto) => (texto.trim() === "" ? "Escribe el motivo." : "")}
          valor={motivo}
          alCambiar={setMotivo}
        />
      </Formulario>
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}
