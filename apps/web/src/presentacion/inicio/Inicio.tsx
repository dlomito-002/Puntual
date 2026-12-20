import { esAdmin, type Jornada, type MiPerfil, type Resumen } from "@carrousel/esquemas";
import { Link } from "react-router";
import { ConDatos } from "../componentes/ConDatos.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { useAhora, useResumen } from "../jornadas/consultas.js";
import { dia, duracion, hora, minutosEntre, tramo } from "../formato.js";
import { EnlaceAjustes } from "../jornadas/EnlaceAjustes.js";
import { Senales } from "../jornadas/Senales.js";
import { HorarioDeHoy } from "../horarios/HorarioDeHoy.js";
import { Detectadas } from "../horas-extras/Detectadas.js";
import { SinRevisor } from "../horas-extras/SinRevisor.js";
import { RUTAS } from "../rutas.js";

/** B1. */
export function Inicio() {
  const perfil = useMiPerfil();
  const resumen = useResumen();
  return (
    <>
      <Titulo>Inicio</Titulo>
      <ConDatos consultas={[perfil, resumen]}>{(mio, horas) => <Panel perfil={mio} resumen={horas} />}</ConDatos>
    </>
  );
}

function Panel({ perfil, resumen: { minutos, actual, ultimas } }: { perfil: MiPerfil; resumen: Resumen }) {
  const zona = perfil.empresa.zonaHoraria;
  return (
    <>
      <p>Hola, {perfil.nombreCompleto}.</p>
      {actual ? <EnCurso jornada={actual} zona={zona} /> : <SinJornada />}
      {esAdmin(perfil.rol) && <SinRevisor perfil={perfil} />}
      <Detectadas zona={zona} />
      <HorarioDeHoy zona={zona} />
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

function FilaJornada({ jornada, zona }: { jornada: Resumen["ultimas"][number]; zona: string }) {
  const { parque, entradaEn, salidaEn } = jornada;
  return (
    <li>
      <div>
        <strong>{parque.nombre}</strong>
        <span>{tramo(entradaEn, salidaEn, zona)}</span>
        <Senales jornada={jornada} />
        <EnlaceAjustes jornada={jornada} zona={zona} />
      </div>
      {salidaEn && <span>{duracion(minutosEntre(entradaEn, salidaEn))}</span>}
    </li>
  );
}
