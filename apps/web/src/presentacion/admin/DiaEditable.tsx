import { TOLERANCIA_MAXIMA_MIN } from "@carrousel/esquemas";
import { Campo } from "../componentes/Campo.js";
import { avisoNocturno } from "../horarios/semana.js";
import type { Borrador } from "./borrador-turno.js";

interface Propiedades {
  dia: number;
  nombre: string;
  borrador: Borrador | null;
  alAlternar: (conTurno: boolean) => void;
  alCambiar: (borrador: Borrador) => void;
}

const TOLERANCIA = { type: "number", inputMode: "numeric", min: 0, max: TOLERANCIA_MAXIMA_MIN } as const;

export function DiaEditable({ dia, nombre, borrador, alAlternar, alCambiar }: Propiedades) {
  return (
    <fieldset className="dia-editable">
      <legend>{nombre}</legend>
      <label className="casilla">
        <input type="checkbox" checked={borrador !== null} onChange={(evento) => alAlternar(evento.target.checked)} /> Con
        turno
      </label>
      {borrador && <CamposTurno dia={dia} borrador={borrador} alCambiar={alCambiar} />}
    </fieldset>
  );
}

function CamposTurno({ dia, borrador, alCambiar }: Pick<Propiedades, "dia" | "alCambiar"> & { borrador: Borrador }) {
  const { entrada, salida, toleranciaEntrada, toleranciaSalida } = borrador;
  const nocturno = entrada && salida ? avisoNocturno(dia, borrador) : null;
  return (
    <div className="campos-turno">
      <Campo
        etiqueta="Entrada"
        type="time"
        valor={entrada}
        alCambiar={(valor) => alCambiar({ ...borrador, entrada: valor })}
      />
      <Campo
        etiqueta="Salida"
        type="time"
        valor={salida}
        alCambiar={(valor) => alCambiar({ ...borrador, salida: valor })}
      />
      <Campo
        {...TOLERANCIA}
        etiqueta="Tolerancia al entrar (min)"
        valor={toleranciaEntrada}
        alCambiar={(valor) => alCambiar({ ...borrador, toleranciaEntrada: valor })}
      />
      <Campo
        {...TOLERANCIA}
        etiqueta="Tolerancia al salir (min)"
        valor={toleranciaSalida}
        alCambiar={(valor) => alCambiar({ ...borrador, toleranciaSalida: valor })}
      />
      {nocturno && <p className="ayuda">{nocturno}</p>}
    </div>
  );
}
