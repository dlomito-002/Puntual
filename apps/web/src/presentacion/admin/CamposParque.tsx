import {
  CODIGO_PARQUE_MAXIMO,
  DIRECCION_PARQUE_MAXIMA,
  NOMBRE_PARQUE_MAXIMO,
  RADIO_MAXIMO_M,
  RADIO_MINIMO_M,
} from "@carrousel/esquemas";
import { Campo } from "../componentes/Campo.js";
import type { BorradorParque } from "./borrador-parque.js";
import { SelectorCentro } from "./SelectorCentro.js";
import { UbicacionParque } from "./UbicacionParque.js";

interface Propiedades {
  borrador: BorradorParque;
  alCambiar: (cambios: Partial<BorradorParque>) => void;
  bloqueado: boolean;
}

/** C6: los datos de un parque, para crearlo o para editarlo. */
export const CamposParque = ({ borrador, alCambiar, bloqueado }: Propiedades) => (
  // Bloqueado mientras se envía: lo que se cambiara no se guardaría.
  <fieldset className="pila sin-marco" disabled={bloqueado}>
    <Campo
      etiqueta="Código"
      autoComplete="off"
      maxLength={CODIGO_PARQUE_MAXIMO}
      valor={borrador.codigo}
      alCambiar={(codigo) => alCambiar({ codigo })}
    />
    <Campo
      etiqueta="Nombre"
      autoComplete="off"
      maxLength={NOMBRE_PARQUE_MAXIMO}
      valor={borrador.nombre}
      alCambiar={(nombre) => alCambiar({ nombre })}
    />
    <Campo
      etiqueta="Dirección (opcional)"
      required={false}
      maxLength={DIRECCION_PARQUE_MAXIMA}
      valor={borrador.direccion}
      alCambiar={(direccion) => alCambiar({ direccion })}
    />
    <UbicacionParque borrador={borrador} alCambiar={alCambiar} />
    <Campo
      etiqueta="Radio de la geocerca (metros)"
      type="number"
      inputMode="numeric"
      step={1}
      min={RADIO_MINIMO_M}
      max={RADIO_MAXIMO_M}
      valor={borrador.radioMetros}
      alCambiar={(radioMetros) => alCambiar({ radioMetros })}
    />
    <SelectorCentro
      etiqueta="Centro principal"
      valor={borrador.centroCostoId}
      alCambiar={(centroCostoId) => alCambiar({ centroCostoId })}
    />
  </fieldset>
);
