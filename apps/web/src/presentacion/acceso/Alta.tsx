import type { MiSolicitud } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { pedirEnlaceCorreo, solicitarAlta } from "../../datos/acceso.js";
import { Aviso, AvisoError } from "../componentes/Aviso.js";
import { BotonSalir } from "../componentes/BotonSalir.js";
import { Campo } from "../componentes/Campo.js";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { Formulario } from "../componentes/Formulario.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";
import { useEstado } from "../consultas.js";
import { CLAVE_MI_ALTA, useMiAlta } from "./useMiAlta.js";

const PUESTO_ESPECIALISTA = "Especialista";
/** Cada cuánto se mira si ya aprobaron el alta, mientras la persona espera. */
const CADA_CUANTO_MS = 15_000;

/** A4: cuenta sin perfil. Primero confirma el correo y después solicita el alta. */
export function Alta() {
  const alta = useMiAlta();
  return (
    <PaginaSimple titulo="Únete a tu empresa">
      {alta.isPending && <Cargando />}
      {alta.isError && !alta.data && <FalloDeCarga error={alta.error} reintentar={() => void alta.refetch()} />}
      {alta.data &&
        (alta.data.emailVerificado ? (
          <Solicitud solicitud={alta.data.solicitud} />
        ) : (
          <CorreoSinConfirmar email={alta.data.email} />
        ))}
      <BotonSalir />
    </PaginaSimple>
  );
}

function CorreoSinConfirmar({ email }: { email: string }) {
  const cliente = useQueryClient();
  const refrescar = () => cliente.invalidateQueries({ queryKey: CLAVE_MI_ALTA });
  const reenviar = useMutation({
    mutationFn: pedirEnlaceCorreo,
    onSuccess: (estado) => (estado === "ya_confirmado" ? refrescar() : undefined),
  });
  return (
    <div className="pila">
      <p>
        Antes de seguir, confirma tu correo: abre el enlace que enviamos a <strong>{email}</strong>. Mira también en el correo
        no deseado.
      </p>
      {reenviar.data === "enviado" && <Aviso tipo="exito">Enlace enviado. Caduca en 24 horas.</Aviso>}
      <AvisoError error={reenviar.error} />
      <button type="button" className="boton" onClick={() => void refrescar()}>
        Ya lo confirmé
      </button>
      <button type="button" className="boton boton-secundario" disabled={reenviar.isPending} onClick={() => reenviar.mutate()}>
        Enviar otro enlace
      </button>
    </div>
  );
}

function Solicitud({ solicitud }: { solicitud: MiSolicitud | null }) {
  const [corrigiendo, setCorrigiendo] = useState(false);
  const pendiente = solicitud?.estado === "pendiente";
  // Al aprobarla, el estado pasa a "activo" y la app entra sola.
  useEstado({ cadaMs: pendiente ? CADA_CUANTO_MS : false });

  if (pendiente && !corrigiendo) {
    return (
      <div className="pila">
        <Aviso tipo="info">Tu solicitud está pendiente. En cuanto la aprueben, entrarás automáticamente.</Aviso>
        <dl className="datos">
          <dt>Nombre</dt>
          <dd>{solicitud.nombre}</dd>
          <dt>Puesto</dt>
          <dd>{solicitud.puesto}</dd>
        </dl>
        <button type="button" className="boton boton-secundario" onClick={() => setCorrigiendo(true)}>
          Corregir la solicitud
        </button>
      </div>
    );
  }
  return (
    <>
      {solicitud?.estado === "rechazado" && (
        <Aviso tipo="error">Rechazaron tu solicitud: {solicitud.motivoRechazo}. Corrígela y vuelve a enviarla.</Aviso>
      )}
      <FormularioAlta anterior={solicitud} alEnviar={() => setCorrigiendo(false)} />
    </>
  );
}

function FormularioAlta({ anterior, alEnviar }: { anterior: MiSolicitud | null; alEnviar: () => void }) {
  const cliente = useQueryClient();
  const [codigoEmpresa, setCodigoEmpresa] = useState("");
  const [nombre, setNombre] = useState(anterior?.nombre ?? "");
  const [esOtro, setEsOtro] = useState(anterior !== null && anterior.puesto !== PUESTO_ESPECIALISTA);
  const [otroPuesto, setOtroPuesto] = useState(esOtro ? (anterior?.puesto ?? "") : "");
  const enviar = useMutation({
    mutationFn: solicitarAlta,
    onSuccess: async () => {
      await cliente.invalidateQueries({ queryKey: CLAVE_MI_ALTA });
      alEnviar();
    },
  });

  return (
    <Formulario
      boton="Enviar solicitud"
      enviando={enviar.isPending}
      error={enviar.error}
      alEnviar={() => enviar.mutate({ codigoEmpresa, nombre, puesto: esOtro ? otroPuesto : PUESTO_ESPECIALISTA })}
    >
      <Campo
        etiqueta="Código de empresa"
        ayuda="Te lo da tu administrador."
        autoComplete="off"
        autoCapitalize="characters"
        maxLength={64}
        valor={codigoEmpresa}
        alCambiar={setCodigoEmpresa}
      />
      <Campo etiqueta="Nombre completo" autoComplete="name" maxLength={160} valor={nombre} alCambiar={setNombre} />
      <fieldset className="opciones">
        <legend>Puesto</legend>
        <label>
          <input type="radio" name="puesto" checked={!esOtro} onChange={() => setEsOtro(false)} /> {PUESTO_ESPECIALISTA}
        </label>
        <label>
          <input type="radio" name="puesto" checked={esOtro} onChange={() => setEsOtro(true)} /> Otro
        </label>
      </fieldset>
      {esOtro && <Campo etiqueta="¿Cuál es tu puesto?" maxLength={120} valor={otroPuesto} alCambiar={setOtroPuesto} />}
    </Formulario>
  );
}
