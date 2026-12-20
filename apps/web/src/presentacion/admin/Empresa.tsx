import { type ConfiguracionEmpresa, PRECISION_GPS_MAXIMA, PRECISION_GPS_MINIMA } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { configurarEmpresa } from "../../datos/empresa.js";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { ConEtiqueta } from "../componentes/ConEtiqueta.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { hora } from "../formato.js";
import { useAhora } from "../jornadas/consultas.js";
import { CLAVE_EMPRESA, useEmpresa } from "./consultas.js";
import { zonasPorRegion } from "./zonas.js";

/** C7. */
export function Empresa() {
  const empresa = useEmpresa();
  return (
    <>
      <Titulo>Configuración de la empresa</Titulo>
      <ConDatos consultas={[empresa]}>{(guardada) => <Configuracion guardada={guardada} />}</ConDatos>
    </>
  );
}

function Configuracion({ guardada }: { guardada: ConfiguracionEmpresa }) {
  // Null: sin tocar. Sigue lo que diga el servidor y no se envía, para no deshacer el cambio de otro admin.
  const [zona, setZona] = useState<string | null>(null);
  const [precision, setPrecision] = useState<string | null>(null);
  const cliente = useQueryClient();
  const guardado = useMutation({
    mutationFn: configurarEmpresa,
    onSuccess: (nueva) => {
      cliente.setQueryData(CLAVE_EMPRESA, nueva);
      setZona(null);
      setPrecision(null);
    },
  });
  const alEnviar = (): void =>
    guardado.mutate({
      ...(zona !== null && { zonaHoraria: zona }),
      ...(precision !== null && { precisionGpsMaxima: Number(precision) }),
    });

  return (
    <Formulario boton="Guardar" enviando={guardado.isPending} error={guardado.error} alEnviar={alEnviar}>
      {/* Bloqueado mientras se envía: lo que se cambiara no se guardaría. */}
      <fieldset className="pila sin-marco" disabled={guardado.isPending}>
        <SelectorZona guardada={guardada.zonaHoraria} valor={zona ?? guardada.zonaHoraria} alCambiar={setZona} />
        {zona !== null && zona !== guardada.zonaHoraria && (
          <Aviso tipo="info">
            Al guardar, toda la empresa verá las horas en la zona nueva, y los horarios se seguirán con ella desde la
            próxima entrada. Las jornadas ya marcadas conservan el horario que tenían.
          </Aviso>
        )}
        <Campo
          etiqueta="Precisión máxima del GPS (metros)"
          ayuda="Un marcaje con peor precisión se acepta, pero queda señalado como «GPS impreciso»."
          type="number"
          inputMode="numeric"
          min={PRECISION_GPS_MINIMA}
          max={PRECISION_GPS_MAXIMA}
          valor={precision ?? String(guardada.precisionGpsMaxima)}
          alCambiar={setPrecision}
        />
      </fieldset>
      {guardado.isSuccess && zona === null && precision === null && <Aviso tipo="exito">Configuración guardada.</Aviso>}
    </Formulario>
  );
}

interface PropiedadesZona {
  guardada: string;
  valor: string;
  alCambiar: (zona: string) => void;
}

/** La hora actual permite comprobar que es la zona correcta. */
function SelectorZona({ guardada, valor, alCambiar }: PropiedadesZona) {
  const ahora = useAhora();
  const regiones = useMemo(() => zonasPorRegion(guardada), [guardada]);
  return (
    <ConEtiqueta etiqueta="Zona horaria" ayuda={`Ahora son las ${hora(ahora, valor)} en esa zona.`}>
      {(enlace) => (
        <select {...enlace} value={valor} onChange={(evento) => alCambiar(evento.target.value)}>
          {regiones.map(({ nombre, zonas }) => (
            <optgroup key={nombre} label={nombre}>
              {zonas.map((zona) => (
                <option key={zona.valor} value={zona.valor}>
                  {zona.texto}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      )}
    </ConEtiqueta>
  );
}
