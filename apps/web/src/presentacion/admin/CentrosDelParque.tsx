import type { CentroDelParque, ParqueDeLaEmpresa } from "@carrousel/esquemas";
import { type FormEvent, useId, useState } from "react";
import { AvisoError } from "../componentes/Aviso.js";
import { BotonConfirmar } from "../componentes/BotonConfirmar.js";
import { nombreCentro } from "../formato.js";
import { useCentros } from "./consultas.js";
import { SelectorCentro } from "./SelectorCentro.js";

interface Propiedades {
  parque: ParqueDeLaEmpresa;
  bloqueado: boolean;
  error: Error | null;
  /** `alTerminar` solo se llama si sale bien. */
  alCambiar: (centroId: string, activo: boolean, alTerminar?: () => void) => void;
}

/** C6: qué centros de costo pueden marcar en el parque. El principal no se toca desde aquí (RN-06). */
export function CentrosDelParque({ parque, bloqueado, error, alCambiar }: Propiedades) {
  const titulo = useId();
  return (
    <section aria-labelledby={titulo}>
      <h2 id={titulo}>Centros de costo</h2>
      <p className="ayuda">La gente de estos centros puede marcar en este parque e imputarle horas extras.</p>
      <AvisoError error={error} />
      <ul className="bandeja">
        {parque.centros.map((centro) => (
          <FilaCentro
            key={centro.id}
            centro={centro}
            bloqueado={bloqueado}
            alCambiar={() => alCambiar(centro.id, !centro.activo)}
          />
        ))}
      </ul>
      <HabilitarCentro
        // Los que ya están en la lista se activan o desactivan desde ella.
        excluir={parque.centros.map(({ id }) => id)}
        bloqueado={bloqueado}
        alHabilitar={(centroId, alTerminar) => alCambiar(centroId, true, alTerminar)}
      />
    </section>
  );
}

interface PropiedadesFila {
  centro: CentroDelParque;
  bloqueado: boolean;
  alCambiar: () => void;
}

function FilaCentro({ centro, bloqueado, alCambiar }: PropiedadesFila) {
  const nombre = nombreCentro(centro);
  const estado = centro.principal ? "Principal" : centro.activo ? null : "desactivado";
  return (
    <li>
      <p>
        <strong>{nombre}</strong>
        {estado && (
          <>
            <br />
            <span className="ayuda">{estado}</span>
          </>
        )}
      </p>
      {centro.principal ? (
        <p className="ayuda">El principal se cambia arriba, en los datos del parque.</p>
      ) : (
        <div className="acciones">
          {/* Quitarlo deja sin acceso a toda su gente: pide un segundo toque. Volver a activarlo, no. */}
          <BotonConfirmar
            texto={centro.activo ? "Desactivar" : "Activar"}
            confirmacion={centro.activo ? "¿Seguro? Toca para desactivar" : undefined}
            complemento={nombre}
            disabled={bloqueado}
            alConfirmar={alCambiar}
          />
        </div>
      )}
    </li>
  );
}

interface PropiedadesHabilitar {
  excluir: readonly string[];
  bloqueado: boolean;
  alHabilitar: (centroId: string, alTerminar: () => void) => void;
}

function HabilitarCentro({ excluir, bloqueado, alHabilitar }: PropiedadesHabilitar) {
  const centros = useCentros();
  const [elegido, setElegido] = useState("");
  // Pudo habilitarlo otro super admin mientras tanto.
  const centro = excluir.includes(elegido) ? "" : elegido;
  const enviar = (evento: FormEvent): void => {
    evento.preventDefault();
    if (centro) {
      alHabilitar(centro, () => setElegido(""));
    }
  };
  if (centros.data?.every(({ id }) => excluir.includes(id))) {
    return <p className="ayuda">Todos los centros de la empresa ya están en la lista.</p>;
  }
  return (
    <form onSubmit={enviar}>
      <h3>Habilitar otro centro</h3>
      <fieldset className="pila sin-marco" disabled={bloqueado}>
        <SelectorCentro etiqueta="Centro para habilitar" excluir={excluir} valor={centro} alCambiar={setElegido} />
        <button type="submit" className="boton boton-secundario">
          Habilitar
        </button>
      </fieldset>
    </form>
  );
}
