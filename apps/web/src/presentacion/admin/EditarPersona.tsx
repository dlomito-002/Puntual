import { type Persona, type Rol, ROLES } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Link } from "react-router";
import { cambiarPersona, type CambiosPersona } from "../../datos/personas.js";
import { Aviso, AvisoError } from "../componentes/Aviso.js";
import { BotonConfirmar } from "../componentes/BotonConfirmar.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { RUTAS } from "../rutas.js";
import { CLAVE_PERSONAS } from "./consultas.js";
import { SelectorCentro } from "./SelectorCentro.js";
import { SelectorRol } from "./SelectorRol.js";

interface Propiedades {
  persona: Persona;
  /** Recibe lo que se hizo, para decirlo en la lista. */
  alTerminar: (mensaje: string) => void;
  alVolver: () => void;
}

/** C9: rol, centro y acceso de una persona. */
export function EditarPersona({ persona, alTerminar, alVolver }: Propiedades) {
  const { nombre, activo } = persona;
  // Null: sin tocar. Sigue lo que diga el servidor.
  const [rolElegido, setRol] = useState<Rol | null>(null);
  const [centroElegido, setCentro] = useState<string | null>(null);
  const { enviar, enviando, error, esBaja } = useCambiarPersona(persona.id);

  const rol = rolElegido ?? persona.rol;
  const centro = centroElegido ?? persona.centro.id;
  const cambiaCentro = centro !== persona.centro.id;
  const cambios: CambiosPersona = {
    ...(rol !== persona.rol && { rol }),
    ...(cambiaCentro && { centroCostoId: centro }),
  };
  const guardar = (): void =>
    activo
      ? enviar(cambios, () => alTerminar(`Guardaste los cambios de ${nombre}.`))
      : enviar({ ...cambios, activo: true }, () => alTerminar(`Reactivaste a ${nombre}.`));

  return (
    <>
      <Titulo>{nombre}</Titulo>
      <p className="ayuda">{persona.email}</p>
      {!activo && <Aviso tipo="info">Está de baja y no puede entrar. Revisa su rol y su centro antes de reactivarla.</Aviso>}
      <Formulario
        boton={activo ? "Guardar cambios" : "Reactivar"}
        enviando={enviando}
        error={esBaja ? null : error}
        alEnviar={guardar}
      >
        {/* Bloqueado mientras se envía: lo que se cambiara no se guardaría. */}
        <fieldset className="pila sin-marco" disabled={enviando}>
          <SelectorRol ofrecidos={ROLES} valor={rol} alCambiar={setRol} />
          <SelectorCentro valor={centro} alCambiar={setCentro} />
        </fieldset>
        {activo && Object.keys(cambios).length > 0 && (
          <Aviso tipo="info">
            Al guardar tendrá que volver a iniciar sesión.
            {cambiaCentro && " Sus jornadas y sus solicitudes pasarán a verlas quienes gestionen el centro nuevo."}
          </Aviso>
        )}
      </Formulario>
      {activo && (
        <DarDeBaja
          persona={persona}
          enviando={enviando}
          error={esBaja ? error : null}
          alConfirmar={() => enviar({ activo: false }, () => alTerminar(`Diste de baja a ${nombre}.`))}
        />
      )}
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}

interface PropiedadesBaja {
  persona: Persona;
  enviando: boolean;
  error: Error | null;
  alConfirmar: () => void;
}

/** RN-09: no se borra nada. */
function DarDeBaja({ persona, enviando, error, alConfirmar }: PropiedadesBaja) {
  const titulo = useId();
  return (
    <section aria-labelledby={titulo}>
      <h2 id={titulo}>Dar de baja</h2>
      <p className="ayuda">Dejará de poder entrar al momento. Su historial se conserva y podrás reactivarla.</p>
      {persona.jornadaAbierta && (
        <Aviso tipo="info">
          Tiene una jornada abierta y, de baja, no podrá marcar la salida: tendrás que cerrarla tú desde{" "}
          <Link to={RUTAS.cumplimiento}>Cumplimiento</Link>.
        </Aviso>
      )}
      <AvisoError error={error} />
      <BotonConfirmar
        texto="Dar de baja"
        confirmacion="¿Seguro? Toca para dar de baja"
        complemento={`a ${persona.nombre}`}
        disabled={enviando}
        alConfirmar={alConfirmar}
      />
    </section>
  );
}

function useCambiarPersona(id: string) {
  const cliente = useQueryClient();
  const { mutate, isPending, error, variables } = useMutation({
    mutationFn: (cambios: CambiosPersona) => cambiarPersona(id, cambios),
    onSuccess: (nueva) => {
      cliente.setQueryData<Persona[]>(CLAVE_PERSONAS, (personas) => personas?.map((otra) => (otra.id === id ? nueva : otra)));
    },
    onSettled: () => void cliente.invalidateQueries({ queryKey: CLAVE_PERSONAS }),
  });
  return {
    enviando: isPending,
    error,
    /** El último envío fue una baja: su error va junto a ese botón. */
    esBaja: variables?.activo === false,
    /** `alTerminar` no se llama si ya salió de la pantalla: no debe cerrarle lo que abriera después. */
    enviar: (cambios: CambiosPersona, alTerminar: () => void): void => mutate(cambios, { onSuccess: alTerminar }),
  };
}
