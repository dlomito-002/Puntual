import type { PersonaDelEquipo, Turno } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { guardarHorario } from "../../datos/horarios.js";
import { Aviso } from "../componentes/Aviso.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { CLAVE_HORARIOS, useHorario } from "../horarios/consultas.js";
import { SEMANA } from "../horarios/semana.js";
import { aBorrador, aTurno, type Borrador, turnoPropuesto } from "./borrador-turno.js";
import { DiaEditable } from "./DiaEditable.js";

interface Propiedades {
  persona: PersonaDelEquipo;
  alTerminar: () => void;
  alVolver: () => void;
}

/** C5: la semana de una persona. Se guarda entera. */
export function EditarHorario({ persona, alTerminar, alVolver }: Propiedades) {
  const horario = useHorario(persona.id);
  return (
    <>
      <Titulo>{`Horario de ${persona.nombre}`}</Titulo>
      <ConDatos consultas={[horario]}>
        {(turnos) => <FormularioSemana personaId={persona.id} turnos={turnos} alTerminar={alTerminar} />}
      </ConDatos>
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}

interface PropiedadesFormulario {
  personaId: string;
  turnos: readonly Turno[];
  alTerminar: () => void;
}

function FormularioSemana({ personaId, turnos, alTerminar }: PropiedadesFormulario) {
  // Solo los días tocados (null: se quita el turno). Los demás siguen lo que diga el servidor.
  const [cambios, setCambios] = useState<ReadonlyMap<number, Borrador | null>>(new Map());
  const [intentado, setIntentado] = useState(false);
  const { enviar, enviando, error } = useGuardar(personaId);

  const guardado = (dia: number): Borrador | null => {
    const turno = turnos.find((otro) => otro.dia === dia);
    return turno ? aBorrador(turno) : null;
  };
  const semana = SEMANA.map(({ dia, nombre }) => {
    const cambio = cambios.get(dia);
    return { dia, nombre, borrador: cambio === undefined ? guardado(dia) : cambio };
  });
  const cambiar = (dia: number, borrador: Borrador | null): void =>
    setCambios((previos) => new Map(previos).set(dia, borrador));
  const sinDuracion = semana.find(({ borrador }) => borrador && borrador.entrada === borrador.salida);
  const alEnviar = (): void => {
    setIntentado(true);
    if (!sinDuracion) {
      enviar(
        semana.flatMap(({ dia, borrador }) => (borrador ? [aTurno(dia, borrador)] : [])),
        alTerminar,
      );
    }
  };

  return (
    <Formulario boton="Guardar horario" enviando={enviando} error={error} alEnviar={alEnviar}>
      <p className="ayuda">Horas de la empresa. Al añadir un día se copia el turno anterior de la semana.</p>
      {/* Bloqueado mientras se envía: lo que se cambiara no se guardaría. */}
      <fieldset className="pila sin-marco" disabled={enviando}>
        {semana.map(({ dia, nombre, borrador }) => (
          <DiaEditable
            key={dia}
            dia={dia}
            nombre={nombre}
            borrador={borrador}
            alAlternar={(conTurno) => cambiar(dia, conTurno ? (guardado(dia) ?? turnoPropuesto(semana, dia)) : null)}
            alCambiar={(nuevo) => cambiar(dia, nuevo)}
          />
        ))}
      </fieldset>
      {intentado && sinDuracion && (
        <Aviso tipo="error">El {sinDuracion.nombre.toLowerCase()} empieza y termina a la misma hora.</Aviso>
      )}
    </Formulario>
  );
}

function useGuardar(personaId: string) {
  const cliente = useQueryClient();
  const { mutate, isPending, error } = useMutation({
    mutationFn: (dias: readonly Turno[]) => guardarHorario(personaId, dias),
    onSettled: () => void cliente.invalidateQueries({ queryKey: CLAVE_HORARIOS }),
  });
  return {
    enviando: isPending,
    error,
    /** `alTerminar` no se llama si el admin ya volvió: no debe cerrarle lo que abriera después. */
    enviar: (dias: readonly Turno[], alTerminar: () => void): void => mutate(dias, { onSuccess: alTerminar }),
  };
}
