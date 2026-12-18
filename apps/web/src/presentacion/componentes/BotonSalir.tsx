import { useMutation } from "@tanstack/react-query";
import { cerrarSesion } from "../../datos/acceso.js";
import { useFijarEstado } from "../consultas.js";
import { AvisoError } from "./Aviso.js";

export function BotonSalir({ texto = "Cerrar sesión" }: { texto?: string }) {
  const fijarEstado = useFijarEstado();
  const salir = useMutation({ mutationFn: cerrarSesion, onSuccess: () => fijarEstado({ estado: "sin_sesion" }) });
  return (
    <>
      <AvisoError error={salir.error} />
      <button type="button" className="boton boton-secundario" disabled={salir.isPending} onClick={() => salir.mutate()}>
        {texto}
      </button>
    </>
  );
}
