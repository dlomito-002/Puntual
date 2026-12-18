import type { Parque } from "@carrousel/esquemas";
import { useId } from "react";

interface Propiedades {
  parques: readonly Parque[];
  elegido: string;
  alElegir: (id: string) => void;
  bloqueado: boolean;
}

export function SelectorParque({ parques, elegido, alElegir, bloqueado }: Propiedades) {
  const id = useId();
  return (
    <div className="campo">
      <label htmlFor={id}>Parque</label>
      <select id={id} required disabled={bloqueado} value={elegido} onChange={(evento) => alElegir(evento.target.value)}>
        <option value="">Elige un parque</option>
        {parques.map((parque) => (
          <option key={parque.id} value={parque.id}>
            {parque.nombre}
          </option>
        ))}
      </select>
    </div>
  );
}
