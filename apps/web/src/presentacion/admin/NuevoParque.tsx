import type { ParqueDeLaEmpresa } from "@carrousel/esquemas";
import { useState } from "react";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { aDatos, PARQUE_VACIO } from "./borrador-parque.js";
import { CamposParque } from "./CamposParque.js";
import { useCrearParque } from "./useParque.js";

interface Propiedades {
  alCrear: (parque: ParqueDeLaEmpresa) => void;
  alVolver: () => void;
}

/** C6. Nace con su centro principal; los demás se habilitan después, en su edición. */
export function NuevoParque({ alCrear, alVolver }: Propiedades) {
  const [borrador, setBorrador] = useState(PARQUE_VACIO);
  const { mutate, enviando, error } = useCrearParque();
  return (
    <>
      <Titulo>Nuevo parque</Titulo>
      <Formulario
        boton="Crear parque"
        enviando={enviando}
        error={error}
        alEnviar={() => mutate(aDatos(borrador), { onSuccess: alCrear })}
      >
        <CamposParque
          borrador={borrador}
          alCambiar={(cambios) => setBorrador((anterior) => ({ ...anterior, ...cambios }))}
          bloqueado={enviando}
        />
      </Formulario>
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}
