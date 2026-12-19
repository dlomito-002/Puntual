import type { SolicitudHoras } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import { cancelarSolicitud } from "../../datos/horas-extras.js";
import { Aviso, AvisoError } from "../componentes/Aviso.js";
import { BotonConfirmar } from "../componentes/BotonConfirmar.js";
import { ConDatos } from "../componentes/ConDatos.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { duracion, minutosEntre, nombreCentro, tramo } from "../formato.js";
import { RUTAS } from "../rutas.js";
import { CLAVE_SOLICITUDES, useSolicitudes } from "./consultas.js";
import { SinRevisor } from "./SinRevisor.js";

/** B5: mis solicitudes de horas extras. */
export function HorasExtras() {
  const perfil = useMiPerfil();
  const solicitudes = useSolicitudes();
  return (
    <>
      <Titulo>Horas extras</Titulo>
      {perfil.data && <SinRevisor perfil={perfil.data} />}
      <Link className="boton" to={RUTAS.solicitarHoras}>
        Solicitar horas extras
      </Link>
      <ConDatos consultas={[perfil, solicitudes]}>
        {({ empresa }, mias) => <MisSolicitudes solicitudes={mias} zona={empresa.zonaHoraria} />}
      </ConDatos>
    </>
  );
}

function MisSolicitudes({ solicitudes, zona }: { solicitudes: readonly SolicitudHoras[]; zona: string }) {
  const cliente = useQueryClient();
  const cancelar = useMutation({
    mutationFn: cancelarSolicitud,
    // Espera a la lista: hasta entonces la fila sigue como pendiente y no se debe volver a tocar.
    onSettled: () => cliente.invalidateQueries({ queryKey: CLAVE_SOLICITUDES }),
  });
  // Lo deja el formulario al enviar. Solo se usa para reconocerla en la lista.
  const enviada = (useLocation().state as { enviada?: unknown } | null)?.enviada;
  if (solicitudes.length === 0) {
    return <p className="ayuda">Aquí aparecerán tus solicitudes y su resultado.</p>;
  }
  return (
    <>
      {solicitudes.some(({ id, estado }) => id === enviada && estado === "pendiente") && (
        <Aviso tipo="exito">Solicitud enviada. Aquí verás el resultado cuando la revisen.</Aviso>
      )}
      <AvisoError error={cancelar.error} />
      <ul className="bandeja" aria-label="Mis solicitudes">
        {solicitudes.map((solicitud) => (
          <Fila
            key={solicitud.id}
            solicitud={solicitud}
            zona={zona}
            cancelando={cancelar.isPending}
            alCancelar={() => cancelar.mutate(solicitud.id)}
          />
        ))}
      </ul>
    </>
  );
}

const ESTADOS: Record<SolicitudHoras["estado"], string> = {
  pendiente: "Pendiente",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
  cancelada: "Cancelada",
};

interface PropiedadesFila {
  solicitud: SolicitudHoras;
  zona: string;
  cancelando: boolean;
  alCancelar: () => void;
}

function Fila({ solicitud, zona, cancelando, alCancelar }: PropiedadesFila) {
  const { inicio, fin, parque, centro, justificacion, estado, comentario } = solicitud;
  const cuando = tramo(inicio, fin, zona);
  return (
    <li>
      <p>
        <span className={`estado estado-${estado}`}>{ESTADOS[estado]}</span>
        <br />
        <strong>{cuando}</strong> ({duracion(minutosEntre(inicio, fin))})
        <br />
        {parque.nombre}, {nombreCentro(centro)}
      </p>
      <p className="escrito">{justificacion}</p>
      {comentario && <p className="escrito">Comentario del administrador: {comentario}</p>}
      {estado === "pendiente" && (
        <div className="acciones">
          <BotonConfirmar
            texto="Cancelar"
            confirmacion="¿Seguro? Toca para cancelar"
            complemento={`la del ${cuando}`}
            disabled={cancelando}
            alConfirmar={alCancelar}
          />
        </div>
      )}
    </li>
  );
}
