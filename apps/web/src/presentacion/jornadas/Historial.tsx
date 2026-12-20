import type { Ajuste } from "@carrousel/esquemas";
import { useLocation, useNavigate, useParams } from "react-router";
import { ConDatos } from "../componentes/ConDatos.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { dia, hora, textoIncidencia, tramo } from "../formato.js";
import { RUTAS } from "../rutas.js";
import { useAjustes } from "./consultas.js";

/** C4: qué se corrigió en una jornada. Lo ven la propia persona y sus administradores. */
export function Historial() {
  const { id = "" } = useParams();
  const perfil = useMiPerfil();
  const historial = useAjustes(id);
  const volver = useVolver();
  return (
    <>
      <Titulo>Historial de ajustes</Titulo>
      <ConDatos consultas={[perfil, historial]}>
        {({ empresa }, { empleado, parque, ajustes }) => (
          <>
            <p>
              <strong>{empleado}</strong>
              <br />
              {parque}
            </p>
            {ajustes.length === 0 ? (
              <p className="ayuda">Esta jornada no se ha ajustado.</p>
            ) : (
              <ul className="bandeja" aria-label="Ajustes">
                {ajustes.map((ajuste) => (
                  <Fila key={ajuste.id} ajuste={ajuste} zona={empresa.zonaHoraria} />
                ))}
              </ul>
            )}
          </>
        )}
      </ConDatos>
      <button type="button" className="boton boton-secundario" onClick={volver}>
        Volver
      </button>
    </>
  );
}

function Fila({ ajuste: { motivo, autor, creadoEn, anterior, nueva }, zona }: { ajuste: Ajuste; zona: string }) {
  return (
    <li>
      <p>
        <strong>
          {dia(creadoEn, zona)}, {hora(creadoEn, zona)}
        </strong>
        <br />
        Lo ajustó {autor}
      </p>
      <p className="escrito">Motivo: {motivo}</p>
      <p>
        Antes: {tramo(anterior.entradaEn, anterior.salidaEn, zona)}
        <br />
        Después: {tramo(nueva.entradaEn, nueva.salidaEn, zona)}
      </p>
      {anterior.incidencias.length > 0 && (
        <p className="ayuda">Incidencias que tenía: {anterior.incidencias.map(textoIncidencia).join(", ")}</p>
      )}
    </li>
  );
}

/** A la pantalla anterior, o al inicio si se abrió directamente. */
function useVolver(): () => void {
  const navegar = useNavigate();
  const abiertaDirectamente = useLocation().key === "default";
  return () => void (abiertaDirectamente ? navegar(RUTAS.inicio) : navegar(-1));
}
