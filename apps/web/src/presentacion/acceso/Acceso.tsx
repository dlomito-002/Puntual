import { CODIGOS_ERROR } from "@carrousel/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { consultarGoogle, iniciarSesion, URL_ACCESO_GOOGLE } from "../../datos/acceso.js";
import { esCodigoConocido } from "../../datos/cliente.js";
import { errorDelFragmento } from "../../datos/fragmento.js";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { Formulario } from "../componentes/Formulario.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";
import { useFijarEstado } from "../consultas.js";
import { RUTAS } from "../rutas.js";

/** Solo se muestran textos propios: el fragmento lo puede escribir cualquiera. */
function mensajeDeGoogle(fragmento: string): string | null {
  const codigo = errorDelFragmento(fragmento);
  if (codigo === null) {
    return null;
  }
  return CODIGOS_ERROR[codigo.startsWith("GOOGLE_") && esCodigoConocido(codigo) ? codigo : "GOOGLE_FALLIDO"];
}

/** A1. */
export function Acceso({ confirmandoCorreo }: { confirmandoCorreo: boolean }) {
  const fijarEstado = useFijarEstado();
  const { hash, state } = useLocation();
  const [email, setEmail] = useState("");
  const [contrasena, setContrasena] = useState("");
  const google = useQuery({ queryKey: ["google"], queryFn: consultarGoogle, staleTime: Infinity });
  const entrar = useMutation({ mutationFn: iniciarSesion, onSuccess: fijarEstado });
  const falloGoogle = mensajeDeGoogle(hash);
  const restablecida = (state as { restablecida?: boolean } | null)?.restablecida === true;

  return (
    <PaginaSimple titulo="Iniciar sesión">
      {confirmandoCorreo && <Aviso tipo="info">Entra con la cuenta que creaste para confirmar tu correo.</Aviso>}
      {restablecida && <Aviso tipo="exito">Contraseña cambiada. Entra con la nueva.</Aviso>}
      {falloGoogle && !entrar.error && <Aviso tipo="error">{falloGoogle}</Aviso>}
      <Formulario
        boton="Entrar"
        enviando={entrar.isPending}
        error={entrar.error}
        alEnviar={() => entrar.mutate({ email, contrasena })}
      >
        <Campo etiqueta="Correo" type="email" autoComplete="username" valor={email} alCambiar={setEmail} />
        <Campo
          etiqueta="Contraseña"
          type="password"
          autoComplete="current-password"
          valor={contrasena}
          alCambiar={setContrasena}
        />
      </Formulario>
      {google.data === true && (
        <a className="boton boton-secundario" href={URL_ACCESO_GOOGLE}>
          Entrar con Google
        </a>
      )}
      <nav className="enlaces" aria-label="Otras opciones de acceso">
        <Link to={RUTAS.recuperar}>¿Olvidaste tu contraseña?</Link>
        <Link to={RUTAS.registro}>Crear una cuenta</Link>
      </nav>
    </PaginaSimple>
  );
}
