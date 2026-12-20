import { Link } from "react-router";
import { FalloDeCarga } from "../componentes/Cargando.js";
import { duracion, minutosEntre, tramo } from "../formato.js";
import { RUTAS } from "../rutas.js";
import { useDetectadas } from "./consultas.js";

const ID_TITULO = "horas-detectadas";

/** B4: jornadas con horas extra sin solicitar. Si no hay, no ocupa sitio. */
export function Detectadas({ zona }: { zona: string }) {
  const { data, error, refetch } = useDetectadas();
  if (!data) {
    return error && <FalloDeCarga error={error} reintentar={() => void refetch()} />;
  }
  if (data.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby={ID_TITULO}>
      <h2 id={ID_TITULO}>Horas extra detectadas</h2>
      <p className="ayuda">Saliste después de tu hora y aún no las has solicitado.</p>
      <ul className="bandeja">
        {data.map(({ id, parque, inicio, fin }) => {
          const cuando = tramo(inicio, fin, zona);
          return (
            <li key={id}>
              <p>
                <strong>{cuando}</strong> ({duracion(minutosEntre(inicio, fin))})
                <br />
                {parque.nombre}
              </p>
              <div className="acciones">
                <Link
                  className="boton boton-secundario"
                  to={`${RUTAS.solicitarHoras}?jornada=${id}`}
                  aria-label={`Solicitar las del ${cuando}`}
                >
                  Solicitar
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
