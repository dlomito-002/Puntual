import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { aceptarInvitacion, consultarInvitacion } from "../../datos/acceso.js";
import { Aviso } from "../componentes/Aviso.js";
import { CampoContrasenaNueva } from "../componentes/CampoContrasenaNueva.js";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { Formulario } from "../componentes/Formulario.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";
import { useFijarEstado } from "../consultas.js";
import { NOMBRE_ROL } from "../roles.js";
import { RUTAS } from "../rutas.js";
import { useTokenDelEnlace } from "../useTokenDelEnlace.js";

/** C3, lado de la persona invitada. */
export function Invitacion() {
  const token = useTokenDelEnlace();
  return (
    <PaginaSimple titulo="Activa tu acceso">
      {token === null ? (
        <Aviso tipo="error">El enlace está incompleto. Ábrelo de nuevo desde el correo.</Aviso>
      ) : (
        <Aceptar key={token} token={token} />
      )}
      <nav className="enlaces" aria-label="Otras opciones de acceso">
        <Link to={RUTAS.inicio}>Ya tengo acceso</Link>
      </nav>
    </PaginaSimple>
  );
}

function Aceptar({ token }: { token: string }) {
  const navegar = useNavigate();
  const fijarEstado = useFijarEstado();
  const [contrasena, setContrasena] = useState("");
  // gcTime 0: el token es la clave de la consulta y no debe quedarse en memoria.
  const invitacion = useQuery({
    queryKey: ["invitacion", token],
    queryFn: () => consultarInvitacion(token),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const aceptar = useMutation({
    mutationFn: aceptarInvitacion,
    onSuccess: async (estado) => {
      await fijarEstado(estado);
      await navegar(RUTAS.inicio, { replace: true });
    },
  });

  if (invitacion.isPending) {
    return <Cargando />;
  }
  if (invitacion.isError) {
    return <FalloDeCarga error={invitacion.error} reintentar={() => void invitacion.refetch()} />;
  }
  const { empresa, email, nombre, rol, requiereContrasena } = invitacion.data;
  return (
    <>
      <p>
        {nombre}, <strong>{empresa}</strong> te invitó como {NOMBRE_ROL[rol].toLowerCase()}. Entrarás con{" "}
        <strong>{email}</strong>.
      </p>
      <Formulario
        boton="Aceptar invitación"
        enviando={aceptar.isPending}
        error={aceptar.error}
        alEnviar={() => aceptar.mutate(requiereContrasena ? { token, contrasena } : { token })}
      >
        {requiereContrasena && (
          <CampoContrasenaNueva etiqueta="Elige una contraseña" valor={contrasena} alCambiar={setContrasena} />
        )}
      </Formulario>
    </>
  );
}
