import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { registrar } from "../../datos/acceso.js";
import { Campo } from "../componentes/Campo.js";
import { CampoContrasenaNueva } from "../componentes/CampoContrasenaNueva.js";
import { Formulario } from "../componentes/Formulario.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";
import { useFijarEstado } from "../consultas.js";
import { RUTAS } from "../rutas.js";

/** A2. */
export function Registro() {
  const fijarEstado = useFijarEstado();
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [contrasena, setContrasena] = useState("");
  const crear = useMutation({ mutationFn: registrar, onSuccess: fijarEstado });

  return (
    <PaginaSimple titulo="Crear una cuenta">
      <Formulario
        boton="Crear cuenta"
        enviando={crear.isPending}
        error={crear.error}
        alEnviar={() => crear.mutate({ nombre, email, contrasena })}
      >
        <Campo etiqueta="Nombre completo" autoComplete="name" maxLength={160} valor={nombre} alCambiar={setNombre} />
        <Campo etiqueta="Correo" type="email" autoComplete="username" valor={email} alCambiar={setEmail} />
        <CampoContrasenaNueva valor={contrasena} alCambiar={setContrasena} />
      </Formulario>
      <nav className="enlaces" aria-label="Otras opciones de acceso">
        <Link to={RUTAS.acceso}>Ya tengo una cuenta</Link>
      </nav>
    </PaginaSimple>
  );
}
