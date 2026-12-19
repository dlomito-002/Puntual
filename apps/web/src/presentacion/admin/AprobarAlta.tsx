import { useState } from "react";
import { aprobarAlta } from "../../datos/admin.js";
import { Formulario } from "../componentes/Formulario.js";
import { Selector } from "../componentes/Selector.js";
import { Titulo } from "../componentes/Titulo.js";
import { CLAVE_ALTAS, usePuestos } from "./consultas.js";
import { DatosAlta, type PropiedadesResolver } from "./DatosAlta.js";
import { SelectorCentro } from "./SelectorCentro.js";
import { useResolver } from "./useResolver.js";

export function AprobarAlta({ alta, alTerminar, alVolver }: PropiedadesResolver) {
  const { data: puestos = [] } = usePuestos();
  const [centroCostoId, setCentro] = useState("");
  const [puestoElegido, setPuesto] = useState("");
  // Si el puesto se desactiva mientras tanto, deja de estar elegido.
  const puestoId = puestos.some(({ id }) => id === puestoElegido) ? puestoElegido : "";
  const { enviar, enviando, error } = useResolver(CLAVE_ALTAS, alta.id, aprobarAlta);
  const aprobar = (): void =>
    enviar(puestoId ? { centroCostoId, puestoId } : { centroCostoId }, () =>
      alTerminar(`${alta.nombre} ya puede entrar como empleado.`),
    );
  return (
    <>
      <Titulo>Aprobar alta</Titulo>
      <DatosAlta alta={alta} />
      <Formulario boton="Aprobar" enviando={enviando} error={error} alEnviar={aprobar}>
        <SelectorCentro valor={centroCostoId} alCambiar={setCentro} />
        {puestos.length > 0 && (
          <Selector
            etiqueta="Puesto del catálogo (opcional)"
            ayuda="Se conserva también el puesto declarado."
            vacio="Sin puesto del catálogo"
            required={false}
            opciones={puestos.map(({ id, nombre }) => ({ valor: id, texto: nombre }))}
            valor={puestoId}
            alCambiar={setPuesto}
          />
        )}
      </Formulario>
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}
