import type { InvitacionPendiente } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { anularInvitacion } from "../../datos/admin.js";
import { ErrorServidor } from "../../datos/cliente.js";
import { Aviso, AvisoError } from "../componentes/Aviso.js";
import { BotonConfirmar } from "../componentes/BotonConfirmar.js";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";
import { dia, hora } from "../formato.js";
import { NOMBRE_ROL } from "../roles.js";
import { CLAVE_INVITACIONES, useCentros, useInvitaciones } from "./consultas.js";

interface Propiedades {
  alReenviar: (invitacion: InvitacionPendiente) => void;
  bloqueadas: boolean;
  /** Hay una invitación a medio escribir que reenviar otra borraría. */
  hayBorrador: boolean;
}

export function InvitacionesPendientes({ alReenviar, bloqueadas, hayBorrador }: Propiedades) {
  const cliente = useQueryClient();
  const invitaciones = useInvitaciones();
  const anular = useMutation({
    mutationFn: anularInvitacion,
    onSettled: () => cliente.invalidateQueries({ queryKey: CLAVE_INVITACIONES }),
  });
  const yaNoEsta = anular.error instanceof ErrorServidor && anular.error.codigo === "NO_ENCONTRADO";
  return (
    <section>
      <h2>Sin aceptar</h2>
      {yaNoEsta ? (
        <Aviso tipo="error">Esa invitación ya no está pendiente. La lista está actualizada.</Aviso>
      ) : (
        <AvisoError error={anular.error} />
      )}
      {invitaciones.isPending && <Cargando />}
      {invitaciones.isError && !invitaciones.data && (
        <FalloDeCarga error={invitaciones.error} reintentar={() => void invitaciones.refetch()} />
      )}
      {invitaciones.data?.length === 0 && <p className="ayuda">No hay invitaciones pendientes.</p>}
      {invitaciones.data && invitaciones.data.length > 0 && (
        <ul className="bandeja">
          {invitaciones.data.map((invitacion) => (
            <Fila
              key={invitacion.id}
              invitacion={invitacion}
              bloqueada={bloqueadas || anular.isPending}
              hayBorrador={hayBorrador}
              alReenviar={() => alReenviar(invitacion)}
              alAnular={() => anular.mutate(invitacion.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface PropiedadesFila {
  invitacion: InvitacionPendiente;
  bloqueada: boolean;
  hayBorrador: boolean;
  alReenviar: () => void;
  alAnular: () => void;
}

function Fila({ invitacion, bloqueada, hayBorrador, alReenviar, alAnular }: PropiedadesFila) {
  const { email, nombre, rol, centroCostoId, expiraEn, caducada } = invitacion;
  const zona = useMiPerfil().data?.empresa.zonaHoraria;
  const centro = useCentros().data?.find(({ id }) => id === centroCostoId);
  return (
    <li>
      <p>
        <strong>{nombre}</strong>
        <br />
        {email}
        <br />
        {NOMBRE_ROL[rol]}
        {centro && ` en ${centro.nombre}`}
        <br />
        {caducada ? (
          <span className="fuera">Caducada</span>
        ) : (
          zona && `Caduca el ${dia(expiraEn, zona)} a las ${hora(expiraEn, zona)}`
        )}
      </p>
      <div className="acciones">
        <BotonConfirmar
          texto="Reenviar"
          confirmacion={hayBorrador ? "¿Reemplazar lo escrito? Toca para reenviar" : undefined}
          complemento={`a ${nombre}`}
          disabled={bloqueada}
          alConfirmar={alReenviar}
        />
        <BotonConfirmar
          texto="Anular"
          confirmacion="¿Seguro? Toca para anular"
          complemento={`la de ${nombre}`}
          disabled={bloqueada}
          alConfirmar={alAnular}
        />
      </div>
    </li>
  );
}
