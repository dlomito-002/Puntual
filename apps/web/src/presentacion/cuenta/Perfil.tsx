import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { cambiarContrasena } from "../../datos/acceso.js";
import { TEMAS, type Tema } from "../../datos/tema.js";
import { Aviso } from "../componentes/Aviso.js";
import { BotonSalir } from "../componentes/BotonSalir.js";
import { Campo } from "../componentes/Campo.js";
import { CampoContrasenaNueva } from "../componentes/CampoContrasenaNueva.js";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { NOMBRE_ROL } from "../roles.js";
import { useTema } from "../tema.js";
import { useMiPerfil } from "./useMiPerfil.js";

/** A6. */
export const Perfil = () => (
  <>
    <Titulo>Perfil</Titulo>
    <Datos />
    <ElegirTema />
    <CambiarContrasena />
    <BotonSalir />
  </>
);

function Datos() {
  const perfil = useMiPerfil();
  if (perfil.isPending) {
    return <Cargando />;
  }
  if (!perfil.data) {
    return <FalloDeCarga error={perfil.error} reintentar={() => void perfil.refetch()} />;
  }
  const { nombreCompleto, email, rol, empresa } = perfil.data;
  return (
    <dl className="datos">
      <dt>Nombre</dt>
      <dd>{nombreCompleto}</dd>
      <dt>Correo</dt>
      <dd>{email}</dd>
      <dt>Empresa</dt>
      <dd>{empresa.nombre}</dd>
      <dt>Rol</dt>
      <dd>{NOMBRE_ROL[rol]}</dd>
    </dl>
  );
}

const NOMBRE_TEMA: Record<Tema, string> = { automatico: "Automático", claro: "Claro", oscuro: "Oscuro" };

function ElegirTema() {
  const { tema, elegir } = useTema();
  return (
    <fieldset className="opciones">
      <legend>Tema</legend>
      {TEMAS.map((opcion) => (
        <label key={opcion}>
          <input type="radio" name="tema" checked={tema === opcion} onChange={() => elegir(opcion)} /> {NOMBRE_TEMA[opcion]}
        </label>
      ))}
    </fieldset>
  );
}

function CambiarContrasena() {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const cambiar = useMutation({
    mutationFn: cambiarContrasena,
    onSuccess: () => {
      setActual("");
      setNueva("");
    },
  });
  return (
    <section>
      <h2>Cambiar la contraseña</h2>
      <p className="ayuda">
        Se cerrarán tus otras sesiones. Si entras con Google y no tienes contraseña, cierra sesión y usa «¿Olvidaste tu
        contraseña?» para crear una.
      </p>
      {cambiar.isSuccess && <Aviso tipo="exito">Contraseña cambiada.</Aviso>}
      <Formulario
        boton="Cambiar contraseña"
        enviando={cambiar.isPending}
        error={cambiar.error}
        alEnviar={() => cambiar.mutate({ actual, nueva })}
      >
        <Campo
          etiqueta="Contraseña actual"
          type="password"
          autoComplete="current-password"
          valor={actual}
          alCambiar={setActual}
        />
        <CampoContrasenaNueva etiqueta="Contraseña nueva" valor={nueva} alCambiar={setNueva} />
      </Formulario>
    </section>
  );
}
