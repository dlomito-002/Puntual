import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { pedirRecuperacion } from "../../datos/acceso.js";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { Formulario } from "../componentes/Formulario.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";
import { RUTAS } from "../rutas.js";

/** A3: el mensaje es el mismo exista o no la cuenta. */
export function Recuperar() {
  const [email, setEmail] = useState("");
  const pedir = useMutation({ mutationFn: pedirRecuperacion });

  return (
    <PaginaSimple titulo="Recuperar la contraseña">
      {pedir.isSuccess ? (
        <Aviso tipo="exito">
          Si {pedir.variables} tiene una cuenta, le llegará un enlace en unos minutos. Revisa también el correo no deseado.
        </Aviso>
      ) : (
        <Formulario
          boton="Enviar enlace"
          enviando={pedir.isPending}
          error={pedir.error}
          alEnviar={() => pedir.mutate(email)}
        >
          <Campo
            etiqueta="Correo"
            ayuda="Te enviaremos un enlace para elegir una contraseña nueva."
            type="email"
            autoComplete="username"
            valor={email}
            alCambiar={setEmail}
          />
        </Formulario>
      )}
      <nav className="enlaces" aria-label="Otras opciones de acceso">
        <Link to={RUTAS.acceso}>Volver a iniciar sesión</Link>
      </nav>
    </PaginaSimple>
  );
}
