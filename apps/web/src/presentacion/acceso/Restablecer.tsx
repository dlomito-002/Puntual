import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { restablecerContrasena } from "../../datos/acceso.js";
import { Aviso } from "../componentes/Aviso.js";
import { CampoContrasenaNueva } from "../componentes/CampoContrasenaNueva.js";
import { Formulario } from "../componentes/Formulario.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";
import { useFijarEstado } from "../consultas.js";
import { RUTAS } from "../rutas.js";
import { useTokenDelEnlace } from "../useTokenDelEnlace.js";

/** A3: pantalla del enlace de recuperación. */
export function Restablecer() {
  const token = useTokenDelEnlace();
  return (
    <PaginaSimple titulo="Elige una contraseña nueva">
      {token === null ? (
        <Aviso tipo="error">El enlace está incompleto. Ábrelo de nuevo desde el correo o pide otro.</Aviso>
      ) : (
        <ElegirContrasena key={token} token={token} />
      )}
      <nav className="enlaces" aria-label="Otras opciones de acceso">
        <Link to={RUTAS.recuperar}>Pedir otro enlace</Link>
      </nav>
    </PaginaSimple>
  );
}

function ElegirContrasena({ token }: { token: string }) {
  const navegar = useNavigate();
  const fijarEstado = useFijarEstado();
  const [contrasena, setContrasena] = useState("");
  const restablecer = useMutation({
    mutationFn: restablecerContrasena,
    // La API cierra todas las sesiones de la cuenta y borra la cookie de este navegador.
    onSuccess: async () => {
      await fijarEstado({ estado: "sin_sesion" });
      await navegar(RUTAS.acceso, { replace: true, state: { restablecida: true } });
    },
  });

  return (
    <Formulario
      boton="Guardar contraseña"
      enviando={restablecer.isPending}
      error={restablecer.error}
      alEnviar={() => restablecer.mutate({ token, contrasena })}
    >
      <CampoContrasenaNueva etiqueta="Contraseña nueva" valor={contrasena} alCambiar={setContrasena} />
    </Formulario>
  );
}
