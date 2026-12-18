import type { AltaPendiente } from "@carrousel/esquemas";
import { useState } from "react";
import { Aviso } from "../componentes/Aviso.js";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { Titulo } from "../componentes/Titulo.js";
import { AprobarAlta } from "./AprobarAlta.js";
import { useAltas } from "./consultas.js";
import { RechazarAlta } from "./RechazarAlta.js";

/** La solicitud se guarda entera: la lista puede cambiar mientras el admin la resuelve. */
interface EnCurso {
  accion: "aprobar" | "rechazar";
  alta: AltaPendiente;
}

/** C2: bandeja de altas pendientes. */
export function Altas() {
  const [enCurso, setEnCurso] = useState<EnCurso | null>(null);
  const [resultado, setResultado] = useState<string | null>(null);

  if (enCurso) {
    const Pantalla = enCurso.accion === "aprobar" ? AprobarAlta : RechazarAlta;
    return (
      <Pantalla
        alta={enCurso.alta}
        alTerminar={(mensaje) => {
          setResultado(mensaje);
          setEnCurso(null);
        }}
        alVolver={() => setEnCurso(null)}
      />
    );
  }
  return (
    <>
      <Titulo>Altas pendientes</Titulo>
      {resultado && <Aviso tipo="exito">{resultado}</Aviso>}
      <Bandeja
        alElegir={(elegida) => {
          setResultado(null);
          setEnCurso(elegida);
        }}
      />
    </>
  );
}

function Bandeja({ alElegir }: { alElegir: (elegida: EnCurso) => void }) {
  const altas = useAltas();
  if (altas.isPending) {
    return <Cargando />;
  }
  if (!altas.data) {
    return <FalloDeCarga error={altas.error} reintentar={() => void altas.refetch()} />;
  }
  if (altas.data.length === 0) {
    return <p className="ayuda">No hay solicitudes pendientes. Para pedir el alta hace falta el código de empresa.</p>;
  }
  return (
    <ul className="bandeja">
      {altas.data.map((alta) => (
        <li key={alta.id}>
          <p>
            <strong>{alta.nombre}</strong>
            <br />
            {alta.email}
            <br />
            Puesto: {alta.puesto}
          </p>
          <div className="acciones">
            <button
              type="button"
              className="boton"
              aria-label={`Aprobar a ${alta.nombre}`}
              onClick={() => alElegir({ accion: "aprobar", alta })}
            >
              Aprobar
            </button>
            <button
              type="button"
              className="boton boton-secundario"
              aria-label={`Rechazar a ${alta.nombre}`}
              onClick={() => alElegir({ accion: "rechazar", alta })}
            >
              Rechazar
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
