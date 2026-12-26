import { useMutation } from "@tanstack/react-query";
import { URL_ACCESO_GOOGLE } from "../../datos/acceso.js";
import { entrarConGoogleEnApk } from "../../datos/google-app.js";
import { enLaApk, puedeAbrirNavegador } from "../../datos/nativo.js";
import { AvisoError } from "../componentes/Aviso.js";

const TEXTO = "Entrar con Google";
const CLASE = "boton boton-secundario";

/** A1: Google no permite entrar dentro de la APK, así que ahí se abre el navegador del teléfono. */
export function BotonGoogle() {
  const abrir = useMutation({ mutationFn: entrarConGoogleEnApk });
  if (!enLaApk()) {
    return (
      <a className={CLASE} href={URL_ACCESO_GOOGLE}>
        {TEXTO}
      </a>
    );
  }
  if (!puedeAbrirNavegador()) {
    return null;
  }
  return (
    <>
      <AvisoError error={abrir.error} />
      <button type="button" className={CLASE} onClick={() => abrir.mutate()}>
        {TEXTO}
      </button>
    </>
  );
}
