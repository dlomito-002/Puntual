import type { ParqueDeLaEmpresa } from "@carrousel/esquemas";
import { useId, useState } from "react";
import type { CambiosParque } from "../../datos/parques.js";
import { Aviso, AvisoError } from "../componentes/Aviso.js";
import { BotonConfirmar } from "../componentes/BotonConfirmar.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { aBorrador, type BorradorParque, cambiosDe } from "./borrador-parque.js";
import { CamposParque } from "./CamposParque.js";
import { CentrosDelParque } from "./CentrosDelParque.js";
import { useCambiarCentro, useEditarParque } from "./useParque.js";

interface Propiedades {
  parque: ParqueDeLaEmpresa;
  /** Lo que se acaba de hacer con él, como crearlo. */
  mensaje: string | null;
  /** Recibe lo que se hizo, para decirlo en la lista. */
  alTerminar: (mensaje: string) => void;
  alVolver: () => void;
}

/** C6: datos, centros de costo y acceso de un parque. */
export function EditarParque({ parque, mensaje, alTerminar, alVolver }: Propiedades) {
  const [aviso, setAviso] = useState(mensaje);
  const edicion = useEdicion(parque, alTerminar, setAviso);
  return (
    <>
      <Titulo>{parque.nombre}</Titulo>
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      {!parque.activo && <Aviso tipo="info">Está desactivado: nadie puede marcar la entrada aquí.</Aviso>}
      <Formulario
        boton={parque.activo ? "Guardar cambios" : "Reactivar"}
        enviando={edicion.ocupado}
        error={edicion.errorDatos}
        alEnviar={edicion.guardar}
      >
        <CamposParque borrador={edicion.borrador} alCambiar={edicion.tocar} bloqueado={edicion.ocupado} />
        <AvisosDeCambios cambios={edicion.cambios} />
      </Formulario>
      <CentrosDelParque
        parque={parque}
        bloqueado={edicion.ocupado}
        error={edicion.errorCentros}
        alCambiar={edicion.cambiarCentro}
      />
      {parque.activo && (
        <Desactivar
          nombre={parque.nombre}
          bloqueado={edicion.ocupado}
          error={edicion.errorDesactivar}
          alConfirmar={edicion.desactivar}
        />
      )}
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}

const PRINCIPAL_DESACTIVADO =
  "El centro principal anterior quedó desactivado: si su gente tiene que seguir marcando aquí, actívalo abajo.";

function useEdicion(parque: ParqueDeLaEmpresa, alTerminar: (mensaje: string) => void, alQuedarse: (mensaje: string) => void) {
  // Lo que no está aquí no se ha tocado y sigue lo que diga el servidor.
  const [tocados, setTocados] = useState<Partial<BorradorParque>>({});
  const datos = useEditarParque(parque.id);
  const centros = useCambiarCentro(parque.id);
  const borrador = { ...aBorrador(parque), ...tocados };
  const cambios = cambiosDe(parque, borrador);
  // Cada sección enseña solo el error de lo último que se hizo.
  const enviarDatos = (enviados: CambiosParque, texto: (nombre: string) => string): void => {
    centros.reset();
    datos.enviar(enviados, ({ nombre }) => alTerminar(texto(nombre)));
  };
  // RN-06: al cambiar el principal se queda aquí, para volver a activar el anterior si hace falta.
  const enviarPrincipal = (enviados: CambiosParque, hecho: string): void => {
    centros.reset();
    datos.enviar(enviados, () => {
      setTocados({});
      alQuedarse(`${hecho} ${PRINCIPAL_DESACTIVADO}`);
    });
  };
  return {
    borrador,
    cambios,
    // Mientras se envía algo, nada más: lo que se cambiara no iría en lo enviado.
    ocupado: datos.enviando || centros.enviando,
    errorDatos: datos.esDesactivar ? null : datos.error,
    errorDesactivar: datos.esDesactivar ? datos.error : null,
    errorCentros: centros.error,
    tocar: (nuevos: Partial<BorradorParque>): void => setTocados((anteriores) => ({ ...anteriores, ...nuevos })),
    guardar: (): void => {
      const enviados = parque.activo ? cambios : { ...cambios, activo: true };
      if (cambios.centroCostoId !== undefined) {
        enviarPrincipal(enviados, parque.activo ? "Guardaste los cambios." : "Reactivaste el parque.");
        return;
      }
      enviarDatos(enviados, (nombre) => (parque.activo ? `Guardaste los cambios de ${nombre}.` : `Reactivaste ${nombre}.`));
    },
    desactivar: (): void => enviarDatos({ activo: false }, (nombre) => `Desactivaste ${nombre}.`),
    cambiarCentro: (centroId: string, activo: boolean, alHacerlo?: () => void): void => {
      datos.reset();
      centros.enviar(centroId, activo, alHacerlo);
    },
  };
}

const CAMPOS_GEOCERCA = ["latitud", "longitud", "radioMetros"] as const;

function AvisosDeCambios({ cambios }: { cambios: CambiosParque }) {
  return (
    <>
      {cambios.centroCostoId !== undefined && (
        <Aviso tipo="info">
          El centro principal anterior dejará de estar habilitado aquí. Si su gente tiene que seguir marcando en este
          parque, podrás volver a activarlo abajo al guardar.
        </Aviso>
      )}
      {/* RN-14 */}
      {CAMPOS_GEOCERCA.some((campo) => campo in cambios) && (
        <Aviso tipo="info">Quien esté dentro ahora podrá marcar la salida igual: vale la geocerca de cuando entró.</Aviso>
      )}
    </>
  );
}

interface PropiedadesDesactivar {
  nombre: string;
  bloqueado: boolean;
  error: Error | null;
  alConfirmar: () => void;
}

/** RN-17: un parque no se borra. */
function Desactivar({ nombre, bloqueado, error, alConfirmar }: PropiedadesDesactivar) {
  const titulo = useId();
  return (
    <section aria-labelledby={titulo}>
      <h2 id={titulo}>Desactivar parque</h2>
      <p className="ayuda">
        Ya no se podrá marcar la entrada aquí. Quien esté dentro podrá marcar la salida igual. Su historial se conserva y
        podrás reactivarlo.
      </p>
      <AvisoError error={error} />
      <BotonConfirmar
        texto="Desactivar"
        confirmacion="¿Seguro? Toca para desactivar"
        complemento={nombre}
        disabled={bloqueado}
        alConfirmar={alConfirmar}
      />
    </section>
  );
}
