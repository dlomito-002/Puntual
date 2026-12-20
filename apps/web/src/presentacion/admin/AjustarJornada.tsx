import { instanteDesdeLocal, localDesdeInstante } from "@carrousel/dominio";
import { type JornadaDelEquipo, MOTIVO_AJUSTE_MAXIMO } from "@carrousel/esquemas";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ajustarJornada, type DatosAjuste } from "../../datos/jornadas.js";
import { AreaTexto } from "../componentes/AreaTexto.js";
import { CampoFechaHora } from "../componentes/CampoFechaHora.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { duracion, minutosEntre, tramo } from "../formato.js";

interface Propiedades {
  jornada: JornadaDelEquipo;
  zona: string;
  alTerminar: () => void;
  alVolver: () => void;
}

/** C4: corregir las horas de una jornada, o cerrar la que se quedó abierta. Lo que vale lo decide el servidor. */
export function AjustarJornada({ jornada, zona: zonaActual, alTerminar, alVolver }: Propiedades) {
  // La de cuando se abrió: si la empresa cambia de zona mientras tanto, lo escrito sería otra hora sin que se note.
  const [zona] = useState(zonaActual);
  const { id, version, empleado, parque, entradaEn, salidaEn } = jornada;
  const entrada = useHora(entradaEn, zona);
  const salida = useHora(salidaEn, zona);
  const [motivo, setMotivo] = useState("");
  // Sin invalidar nada: la lista se vuelve a pedir al mostrarse.
  const ajuste = useMutation({ mutationFn: (datos: DatosAjuste) => ajustarJornada(id, datos) });

  const desde = entrada.nueva ?? entradaEn;
  const hasta = salida.nueva ?? salidaEn;
  const alEnviar = (): void =>
    ajuste.mutate(
      {
        version,
        ...(entrada.nueva && { entradaEn: entrada.nueva }),
        ...(salida.nueva && { salidaEn: salida.nueva }),
        motivo,
      },
      // Aquí y no en las opciones: si el admin ya volvió, no debe cerrarle lo que abriera después.
      { onSuccess: alTerminar },
    );

  return (
    <>
      <Titulo>Ajustar jornada</Titulo>
      <p>
        <strong>{empleado.nombre}</strong>
        <br />
        {tramo(entradaEn, salidaEn, zona)}
        <br />
        {parque.nombre}
      </p>
      <Formulario boton="Guardar ajuste" enviando={ajuste.isPending} error={ajuste.error} alEnviar={alEnviar}>
        {/* Bloqueado mientras se envía: lo que se cambiara no iría en el ajuste. */}
        <fieldset className="pila sin-marco" disabled={ajuste.isPending}>
          <CampoFechaHora etiqueta="Entrada" valor={entrada.texto} alCambiar={entrada.escribir} />
          {/* Una jornada cerrada no se vuelve a abrir. */}
          <CampoFechaHora etiqueta="Salida" required={salidaEn !== null} valor={salida.texto} alCambiar={salida.escribir} />
          {(!hasta || hasta > desde) && (
            <p className="ayuda">
              Quedará así: {tramo(desde, hasta, zona)}
              {hasta && ` (${duracion(minutosEntre(desde, hasta))})`}
            </p>
          )}
          <AreaTexto
            etiqueta="Motivo"
            ayuda="Queda en el historial de la jornada, que la persona también puede ver."
            required
            maxLength={MOTIVO_AJUSTE_MAXIMO}
            comprobar={(texto) => (texto.trim() === "" ? "Escribe el motivo." : "")}
            valor={motivo}
            alCambiar={setMotivo}
          />
        </fieldset>
      </Formulario>
      <button type="button" className="boton boton-secundario" onClick={alVolver}>
        Volver
      </button>
    </>
  );
}

/** El campo no tiene segundos: `nueva` es null si no se cambió, para no perder los del marcaje. */
function useHora(guardada: Date | null, zona: string) {
  const inicial = guardada ? localDesdeInstante(guardada, zona) : "";
  const [texto, escribir] = useState(inicial);
  return { texto, escribir, nueva: texto === inicial ? null : instanteDesdeLocal(texto, zona) };
}
