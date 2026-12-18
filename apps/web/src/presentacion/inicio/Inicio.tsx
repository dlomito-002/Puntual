import type { Jornada, Resumen } from "@carrousel/esquemas";
import { Link } from "react-router";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { useAhora, useResumen } from "../jornadas/consultas.js";
import { dia, duracion, hora, minutosEntre } from "../jornadas/formato.js";
import { RUTAS } from "../rutas.js";

/** B1. El horario de hoy y las horas extra detectadas llegan con sus fases. */
export function Inicio() {
  const perfil = useMiPerfil();
  const resumen = useResumen();
  const fallo = [perfil, resumen].find((consulta) => consulta.isError && !consulta.data);
  return (
    <>
      <Titulo>Inicio</Titulo>
      {fallo?.error ? (
        <FalloDeCarga
          error={fallo.error}
          reintentar={() => {
            void perfil.refetch();
            void resumen.refetch();
          }}
        />
      ) : perfil.data && resumen.data ? (
        <Panel resumen={resumen.data} nombre={perfil.data.nombreCompleto} zona={perfil.data.empresa.zonaHoraria} />
      ) : (
        <Cargando />
      )}
    </>
  );
}

function Panel({ resumen: { minutos, actual, ultimas }, nombre, zona }: { resumen: Resumen; nombre: string; zona: string }) {
  return (
    <>
      <p>Hola, {nombre}.</p>
      {actual ? <EnCurso jornada={actual} zona={zona} /> : <SinJornada />}
      <section>
        <h2>Horas trabajadas</h2>
        <dl className="horas">
          <Horas periodo="Hoy" minutos={minutos.hoy} />
          <Horas periodo="Esta semana" minutos={minutos.semana} />
          <Horas periodo="Este mes" minutos={minutos.mes} />
        </dl>
        {actual && <p className="ayuda">La jornada en curso se suma al marcar la salida.</p>}
      </section>
      <section>
        <h2>Últimos marcajes</h2>
        {ultimas.length === 0 ? (
          <p className="ayuda">Aquí aparecerán tus entradas y salidas.</p>
        ) : (
          <ul className="marcajes">
            {ultimas.map((jornada) => (
              <FilaJornada key={jornada.id} jornada={jornada} zona={zona} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function EnCurso({ jornada, zona }: { jornada: Jornada; zona: string }) {
  const ahora = useAhora();
  return (
    <section className="jornada-actual" aria-label="Jornada en curso">
      <p>
        En <strong>{jornada.parque.nombre}</strong> desde el {dia(jornada.entradaEn, zona)} a las {hora(jornada.entradaEn, zona)}
      </p>
      <p className="transcurrido">{duracion(minutosEntre(jornada.entradaEn, ahora))}</p>
      <Link className="boton" to={RUTAS.marcar}>
        Marcar salida
      </Link>
    </section>
  );
}

const SinJornada = () => (
  <section className="jornada-actual" aria-label="Marcar">
    <p>No tienes ninguna jornada en curso.</p>
    <Link className="boton" to={RUTAS.marcar}>
      Marcar entrada
    </Link>
  </section>
);

const Horas = ({ periodo, minutos }: { periodo: string; minutos: number }) => (
  <div>
    <dt>{periodo}</dt>
    <dd>{duracion(minutos)}</dd>
  </div>
);

/** Qué marcajes quedaron fuera del parque, si alguno. */
function fueraDelParque({ entradaDentro, salidaDentro }: Jornada): string | null {
  const salidaFuera = salidaDentro === false;
  if (!entradaDentro && salidaFuera) {
    return "Entrada y salida fuera del parque";
  }
  if (!entradaDentro) {
    return "Entrada fuera del parque";
  }
  return salidaFuera ? "Salida fuera del parque" : null;
}

function FilaJornada({ jornada, zona }: { jornada: Jornada; zona: string }) {
  const { parque, entradaEn, salidaEn } = jornada;
  const fuera = fueraDelParque(jornada);
  const diaEntrada = dia(entradaEn, zona);
  const diaSalida = salidaEn && dia(salidaEn, zona);
  return (
    <li>
      <div>
        <strong>{parque.nombre}</strong>
        <span>
          {diaEntrada}, {hora(entradaEn, zona)} –{" "}
          {salidaEn ? `${diaSalida === diaEntrada ? "" : `${diaSalida}, `}${hora(salidaEn, zona)}` : "en curso"}
        </span>
        {fuera && <span className="fuera">{fuera}</span>}
      </div>
      {salidaEn && <span>{duracion(minutosEntre(entradaEn, salidaEn))}</span>}
    </li>
  );
}
