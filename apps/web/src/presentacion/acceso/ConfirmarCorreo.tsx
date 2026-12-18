import { useMutation, useQueryClient } from "@tanstack/react-query";
import { confirmarCorreo } from "../../datos/acceso.js";
import { Aviso } from "../componentes/Aviso.js";
import { BotonSalir } from "../componentes/BotonSalir.js";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { Formulario } from "../componentes/Formulario.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";
import { CLAVE_MI_ALTA, useMiAlta } from "./useMiAlta.js";

/**
 * Confirma con un clic, nunca sola al abrirse, y enseña de qué cuenta se trata:
 * si otra persona registró este correo, su dueño no debe validárselo sin querer.
 */
export function ConfirmarCorreo({ token, alTerminar }: { token: string; alTerminar: () => void }) {
  const cliente = useQueryClient();
  const alta = useMiAlta();
  const confirmar = useMutation({
    mutationFn: () => confirmarCorreo(token),
    onSuccess: async () => {
      await cliente.invalidateQueries({ queryKey: CLAVE_MI_ALTA });
      alTerminar();
    },
  });

  return (
    <PaginaSimple titulo="Confirma tu correo">
      {alta.isPending && <Cargando />}
      {alta.isError && <FalloDeCarga error={alta.error} reintentar={() => void alta.refetch()} />}
      {alta.data?.emailVerificado && <Aviso tipo="exito">{alta.data.email} ya está confirmado.</Aviso>}
      {alta.data && !alta.data.emailVerificado && (
        <Formulario
          boton="Confirmar correo"
          enviando={confirmar.isPending}
          error={confirmar.error}
          alEnviar={() => confirmar.mutate()}
        >
          <p>
            Vas a confirmar <strong>{alta.data.email}</strong>, el correo de la cuenta con la que entraste.
          </p>
        </Formulario>
      )}
      <button type="button" className="boton boton-secundario" onClick={alTerminar}>
        {alta.data?.emailVerificado ? "Continuar" : "Ahora no"}
      </button>
      <BotonSalir texto="Usar otra cuenta" />
    </PaginaSimple>
  );
}
