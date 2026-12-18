import type { Jornada, Parque } from "@carrousel/esquemas";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { Aviso } from "../componentes/Aviso.js";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { Formulario } from "../componentes/Formulario.js";
import { Selector } from "../componentes/Selector.js";
import { Titulo } from "../componentes/Titulo.js";
import type { Posicion } from "../../datos/ubicacion.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { RUTAS } from "../rutas.js";
import { useParques, useResumen } from "./consultas.js";
import { Croquis } from "./Croquis.js";
import { dia, hora } from "../formato.js";
import { type MarcajeHecho, type Marcaje, useMarcar } from "./useMarcar.js";

/** B2: marcar entrada y salida. */
export function Marcar() {
  const { key } = useLocation();
  const resumen = useResumen();
  const parques = useParques();
  const perfil = useMiPerfil();

  if (resumen.isPending || parques.isPending || perfil.isPending) {
    return (
      <>
        <Titulo>Marcar</Titulo>
        <Cargando />
      </>
    );
  }
  // Sin la lista de parques se puede salir igual, pero no entrar.
  const fallo = resumen.data?.actual ? perfil : [resumen, perfil, parques].find((consulta) => !consulta.data);
  if (!resumen.data || !perfil.data || (fallo && !fallo.data)) {
    const reintentar = (): void => {
      void resumen.refetch();
      void parques.refetch();
      void perfil.refetch();
    };
    return (
      <>
        <Titulo>Marcar</Titulo>
        <FalloDeCarga error={fallo?.error ?? new Error("No se pudo cargar.")} reintentar={reintentar} />
      </>
    );
  }
  return (
    // Con la clave, tocar «Marcar» en el menú tras haber marcado empieza de nuevo.
    <PantallaMarcar key={key} actual={resumen.data.actual} parques={parques.data ?? []} zona={perfil.data.empresa.zonaHoraria} />
  );
}

interface PropiedadesPantalla {
  actual: Jornada | null;
  parques: readonly Parque[];
  zona: string;
}

function PantallaMarcar({ actual, parques, zona }: PropiedadesPantalla) {
  const [elegido, setElegido] = useState(parques.length === 1 ? (parques[0]?.id ?? "") : "");
  const marcado = useMarcar();

  if (marcado.hecho) {
    return <Hecho {...marcado.hecho} zona={zona} />;
  }
  if (marcado.sinConfirmar) {
    return (
      <SinConfirmar
        accion={marcado.sinConfirmar.marcaje.tipo}
        error={marcado.errorAlComprobar}
        comprobando={marcado.comprobando}
        alComprobar={marcado.comprobar}
      />
    );
  }
  if (marcado.fuera) {
    const { marcaje, posicion } = marcado.fuera;
    return (
      <PareceFuera
        marcaje={marcaje}
        posicion={posicion}
        alUbicar={() => marcado.marcar(marcaje)}
        alConfirmar={marcado.confirmar}
        alCancelar={marcado.descartar}
      />
    );
  }

  const buscarParque = (id: string): Parque | undefined => parques.find((parque) => parque.id === id);
  const parqueElegido = buscarParque(elegido);
  const siguiente: Marcaje | null = actual
    ? { tipo: "salida", jornada: actual, parque: buscarParque(actual.parque.id) }
    : parqueElegido
      ? { tipo: "entrada", parque: parqueElegido }
      : null;
  const enPantalla = marcado.enMarcha ?? siguiente;
  const jornada = enPantalla?.tipo === "salida" ? enPantalla.jornada : null;
  const accion = jornada ? "salida" : "entrada";
  if (!jornada && parques.length === 0) {
    return (
      <>
        <Titulo>Marcar entrada</Titulo>
        <Aviso tipo="info">No tienes ningún parque disponible. Habla con tu administrador.</Aviso>
      </>
    );
  }
  return (
    <>
      <Titulo>{`Marcar ${accion}`}</Titulo>
      {jornada && (
        <p>
          Entraste en <strong>{jornada.parque.nombre}</strong> el {dia(jornada.entradaEn, zona)} a las{" "}
          {hora(jornada.entradaEn, zona)}.
        </p>
      )}
      {marcado.noLlego && <Aviso tipo="info">El marcaje no llegó a registrarse. Inténtalo de nuevo.</Aviso>}
      <Formulario
        boton={`Marcar ${accion}`}
        textoEnviando={marcado.ocupado === "ubicando" ? "Buscando tu ubicación…" : "Enviando…"}
        enviando={marcado.ocupado !== null}
        error={marcado.error}
        alEnviar={() => {
          if (siguiente) {
            marcado.marcar(siguiente);
          }
        }}
      >
        {!jornada && (
          <Selector
            etiqueta="Parque"
            vacio="Elige un parque"
            opciones={parques.map(({ id, nombre }) => ({ valor: id, texto: nombre }))}
            valor={elegido}
            alCambiar={setElegido}
            disabled={marcado.ocupado !== null}
          />
        )}
      </Formulario>
      <p className="ayuda">Al marcar se usa la ubicación del teléfono. La hora la pone el servidor.</p>
    </>
  );
}

interface PropiedadesFuera {
  marcaje: Marcaje;
  posicion: Posicion;
  alUbicar: () => void;
  alConfirmar: () => void;
  alCancelar: () => void;
}

const PareceFuera = ({ marcaje: { tipo, parque }, posicion, alUbicar, alConfirmar, alCancelar }: PropiedadesFuera) => (
  <>
    <Titulo>Parece que estás fuera</Titulo>
    {parque && <Croquis parque={parque} posicion={posicion} />}
    <p>Puedes marcar igualmente, pero la {tipo} puede quedar registrada fuera del parque.</p>
    <button type="button" className="boton" onClick={alUbicar}>
      Volver a ubicarme
    </button>
    <button type="button" className="boton boton-secundario" onClick={alConfirmar}>
      Marcar {tipo} de todas formas
    </button>
    <button type="button" className="boton boton-secundario" onClick={alCancelar}>
      Cancelar
    </button>
  </>
);

interface PropiedadesSinConfirmar {
  accion: Marcaje["tipo"];
  error: Error | null;
  comprobando: boolean;
  alComprobar: () => void;
}

/** No se ofrece marcar hasta saber qué pasó: reintentar a ciegas podría abrir otra jornada. */
const SinConfirmar = ({ accion, error, comprobando, alComprobar }: PropiedadesSinConfirmar) => (
  <>
    <Titulo>Sin confirmar</Titulo>
    <p>Se cortó la conexión y no sabemos si tu {accion} quedó registrada. Compruébalo cuando tengas internet.</p>
    <Formulario boton="Comprobar" enviando={comprobando} error={error} alEnviar={alComprobar} />
  </>
);

function Hecho({ jornada, posicion, parque, zona }: MarcajeHecho & { zona: string }) {
  const esSalida = jornada.salidaEn !== null;
  const instante = jornada.salidaEn ?? jornada.entradaEn;
  const dentro = esSalida ? jornada.salidaDentro : jornada.entradaDentro;
  const accion = esSalida ? "Salida" : "Entrada";
  return (
    <>
      <Titulo>{`${accion} marcada`}</Titulo>
      <Aviso tipo={dentro ? "exito" : "info"}>
        {accion} a las {hora(instante, zona)} en {jornada.parque.nombre}
        {dentro ? ", dentro del parque." : ". Quedó registrada fuera del parque."}
      </Aviso>
      {parque && <Croquis parque={parque} posicion={posicion} />}
      <Link className="boton" to={RUTAS.inicio}>
        Ir al inicio
      </Link>
    </>
  );
}
