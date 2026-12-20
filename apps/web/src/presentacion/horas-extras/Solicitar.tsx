import type { HorasDetectadas, Parque } from "@carrousel/esquemas";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Aviso } from "../componentes/Aviso.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Selector } from "../componentes/Selector.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { tramo } from "../formato.js";
import { useParques } from "../jornadas/consultas.js";
import { RUTAS } from "../rutas.js";
import { useCentrosDeJornada, useCentrosHabilitados, useDetectadas } from "./consultas.js";
import { elegida, FormularioHoras } from "./FormularioHoras.js";

/** B3: solicitar horas extras, ya hechas o por hacer. Con `?jornada=`, las detectadas en esa jornada (B4). */
export function Solicitar() {
  const jornadaId = useSearchParams()[0].get("jornada");
  return (
    <>
      <Titulo>Solicitar horas extras</Titulo>
      {jornadaId === null ? <Libres /> : <Detectada key={jornadaId} jornadaId={jornadaId} />}
    </>
  );
}

function Libres() {
  const perfil = useMiPerfil();
  const parques = useParques();
  return (
    <ConDatos consultas={[perfil, parques]}>
      {({ empresa }, lugares) =>
        lugares.length === 0 ? (
          <Aviso tipo="info">No tienes ningún lugar disponible. Habla con tu administrador.</Aviso>
        ) : (
          <EnUnLugar lugares={lugares} zona={empresa.zonaHoraria} />
        )
      }
    </ConDatos>
  );
}

function EnUnLugar({ lugares, zona }: { lugares: readonly Parque[]; zona: string }) {
  const [lugar, setLugar] = useState("");
  const parqueId = elegida(lugares, lugar);
  const centros = useCentrosHabilitados(parqueId);
  return (
    <FormularioHoras origen={{ parqueId }} centros={centros} zona={zona}>
      <Selector
        etiqueta="Lugar"
        vacio="Elige un lugar"
        opciones={lugares.map(({ id, nombre }) => ({ valor: id, texto: nombre }))}
        valor={parqueId}
        alCambiar={setLugar}
      />
    </FormularioHoras>
  );
}

function Detectada({ jornadaId }: { jornadaId: string }) {
  const perfil = useMiPerfil();
  const detectadas = useDetectadas();
  return (
    <ConDatos consultas={[perfil, detectadas]}>
      {({ empresa }, todas) => (
        <DeUnaJornada detectada={todas.find(({ id }) => id === jornadaId)} zona={empresa.zonaHoraria} />
      )}
    </ConDatos>
  );
}

/**
 * Se queda con la jornada y la zona con las que se abrió. Al enviar, la jornada
 * deja de estar en la lista, a veces antes de que llegue la respuesta; y si la
 * zona cambiara, las horas ya rellenas pasarían a ser otras.
 */
function DeUnaJornada(actual: { detectada: HorasDetectadas | undefined; zona: string }) {
  const [abierta, abrir] = useState(actual);
  if (!abierta.detectada) {
    if (actual.detectada) {
      abrir(actual);
    }
    return (
      <div className="pila">
        <Aviso tipo="info">Esa jornada ya no tiene horas extra por solicitar.</Aviso>
        <Link className="boton boton-secundario" to={RUTAS.solicitarHoras}>
          Solicitar otras horas
        </Link>
      </div>
    );
  }
  return <FormularioDeJornada detectada={abierta.detectada} zona={abierta.zona} />;
}

/** RN-25: el lugar es el de la jornada, y el rango tiene que caber en ella. */
function FormularioDeJornada({ detectada, zona }: { detectada: HorasDetectadas; zona: string }) {
  const { id, parque, entradaEn, salidaEn } = detectada;
  const centros = useCentrosDeJornada(id);
  return (
    <FormularioHoras origen={{ parqueId: parque.id, jornadaId: id }} centros={centros} zona={zona} propuesta={detectada}>
      <p>
        <strong>{parque.nombre}</strong>
        <br />
        Tu jornada: {tramo(entradaEn, salidaEn, zona)}
      </p>
    </FormularioHoras>
  );
}
