import {
  csvHorasExtra,
  type EstadoSolicitud,
  instanteDesdeLocal,
  mesDe,
  minutosSolicitados,
  NOMBRE_ESTADO_SOLICITUD,
  type Periodo,
  totalesHorasExtra,
} from "@carrousel/dominio";
import type { HorasDelReporte } from "@carrousel/esquemas";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { descargarCsv } from "../../datos/descarga.js";
import { AvisoError } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Formulario } from "../componentes/Formulario.js";
import { Selector } from "../componentes/Selector.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { duracion, fechaCorta, nombreCentro, tramo } from "../formato.js";
import { useReporte } from "./consultas.js";

const POR_PARTES = 50;
const ESTADOS = Object.entries(NOMBRE_ESTADO_SOLICITUD).map(([valor, texto]) => ({ valor, texto }));

/** C8: horas extras del equipo en un periodo, con sus totales y su CSV. */
export function Reporte() {
  const perfil = useMiPerfil();
  return (
    <>
      <Titulo>Reporte de horas extras</Titulo>
      <ConDatos consultas={[perfil]}>{({ empresa }) => <DeUnPeriodo zona={empresa.zonaHoraria} />}</ConDatos>
    </>
  );
}

interface Filtro {
  periodo: Periodo;
  /** Vacío: todos. */
  estado: EstadoSolicitud | "";
}

const esEstado = (texto: string): texto is EstadoSolicitud => Object.hasOwn(NOMBRE_ESTADO_SOLICITUD, texto);

/** En la dirección, como los demás filtros. Lo que no vale se ignora. */
function useFiltro(zona: string): [Filtro, (nuevo: Filtro) => void] {
  const [parametros, setParametros] = useSearchParams();
  const [mesEnCurso] = useState(() => mesDe(new Date(), zona));
  const [desde = "", hasta = "", estado = ""] = ["desde", "hasta", "estado"].map((nombre) => parametros.get(nombre) ?? "");
  const periodoVale = desde <= hasta && [desde, hasta].every((fecha) => instanteDesdeLocal(`${fecha}T00:00`, zona));
  return [
    { periodo: periodoVale ? { desde, hasta } : mesEnCurso, estado: esEstado(estado) ? estado : "" },
    ({ periodo, estado: elegido }) => setParametros({ ...periodo, ...(elegido && { estado: elegido }) }, { replace: true }),
  ];
}

function DeUnPeriodo({ zona }: { zona: string }) {
  const [filtro, setFiltro] = useFiltro(zona);
  const { periodo, estado } = filtro;
  const reporte = useReporte(periodo);
  return (
    <>
      <ElegirPeriodo inicial={periodo} alElegir={(nuevo) => setFiltro({ ...filtro, periodo: nuevo })} />
      <h2>
        Del {fechaCorta(periodo.desde)} al {fechaCorta(periodo.hasta)}
      </h2>
      <ConDatos consultas={[reporte]}>
        {(solicitudes) =>
          solicitudes.length === 0 ? (
            <p className="ayuda">No hay solicitudes de horas extras en este periodo.</p>
          ) : (
            <>
              <Totales solicitudes={solicitudes} />
              <Selector
                etiqueta="Estado"
                vacio="Todos"
                required={false}
                opciones={ESTADOS}
                valor={estado}
                alCambiar={(elegido) => setFiltro({ ...filtro, estado: esEstado(elegido) ? elegido : "" })}
              />
              <Solicitudes
                key={`${periodo.desde} ${periodo.hasta} ${estado}`}
                solicitudes={estado ? solicitudes.filter((s) => s.estado === estado) : solicitudes}
                zona={zona}
                archivo={["horas-extras", ...(estado ? [estado] : []), periodo.desde, "a", periodo.hasta].join("-")}
              />
            </>
          )
        }
      </ConDatos>
    </>
  );
}

/** Se consulta con el botón: a medio escribir, una fecha es otra fecha. */
function ElegirPeriodo({ inicial, alElegir }: { inicial: Periodo; alElegir: (periodo: Periodo) => void }) {
  const [{ desde, hasta }, setPeriodo] = useState(inicial);
  return (
    <Formulario boton="Consultar" enviando={false} error={null} alEnviar={() => alElegir({ desde, hasta })}>
      <div className="campos-turno">
        <Campo etiqueta="Desde" type="date" valor={desde} alCambiar={(nuevo) => setPeriodo({ desde: nuevo, hasta })} />
        <Campo
          etiqueta="Hasta"
          type="date"
          min={desde}
          valor={hasta}
          alCambiar={(nuevo) => setPeriodo({ desde, hasta: nuevo })}
        />
      </div>
    </Formulario>
  );
}

function Totales({ solicitudes }: { solicitudes: readonly HorasDelReporte[] }) {
  const { aprobadas, pendientes, porCentro } = totalesHorasExtra(solicitudes);
  return (
    <section aria-label="Totales">
      <dl className="horas">
        <div>
          <dt>Aprobadas</dt>
          <dd>{duracion(aprobadas)}</dd>
        </div>
        <div>
          <dt>Pendientes</dt>
          <dd>{duracion(pendientes)}</dd>
        </div>
      </dl>
      {porCentro.length > 0 && (
        <table className="tabla">
          <caption>Por centro de costo</caption>
          <thead>
            <tr>
              <th scope="col">Centro de costo</th>
              <th scope="col">Aprobadas</th>
              <th scope="col">Pendientes</th>
            </tr>
          </thead>
          <tbody>
            {porCentro.map(({ centro, ...minutos }) => (
              <tr key={centro.id}>
                <th scope="row">{nombreCentro(centro)}</th>
                <td>{duracion(minutos.aprobadas)}</td>
                <td>{duracion(minutos.pendientes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

interface PropiedadesSolicitudes {
  solicitudes: readonly HorasDelReporte[];
  zona: string;
  /** Nombre del CSV, sin la extensión. */
  archivo: string;
}

function Solicitudes({ solicitudes, zona, archivo }: PropiedadesSolicitudes) {
  const [visibles, setVisibles] = useState(POR_PARTES);
  const descargar = useMutation({ mutationFn: () => descargarCsv(`${archivo}.csv`, csvHorasExtra(solicitudes, zona)) });
  if (solicitudes.length === 0) {
    return <p className="ayuda">No hay solicitudes con ese estado.</p>;
  }
  return (
    <>
      <AvisoError error={descargar.error} />
      <button
        type="button"
        className="boton boton-secundario"
        disabled={descargar.isPending}
        onClick={() => descargar.mutate()}
      >
        Descargar CSV
      </button>
      <ul className="bandeja" aria-label="Solicitudes">
        {solicitudes.slice(0, visibles).map((solicitud) => (
          <Fila key={solicitud.id} solicitud={solicitud} zona={zona} />
        ))}
      </ul>
      {solicitudes.length > visibles && (
        <button type="button" className="boton boton-secundario" onClick={() => setVisibles(visibles + POR_PARTES)}>
          Ver más
        </button>
      )}
    </>
  );
}

function Fila({ solicitud, zona }: { solicitud: HorasDelReporte; zona: string }) {
  const { empleado, parque, centro, estado, inicio, fin, revisor } = solicitud;
  return (
    <li>
      <p>
        <span className={`estado estado-${estado}`}>{NOMBRE_ESTADO_SOLICITUD[estado]}</span>
        <br />
        <strong>{empleado.nombre}</strong>
        <br />
        {tramo(inicio, fin, zona)} ({duracion(minutosSolicitados(solicitud))})
        <br />
        {parque.nombre}, {nombreCentro(centro)}
        {revisor && (
          <>
            <br />
            Revisó: {revisor}
          </>
        )}
      </p>
    </li>
  );
}
