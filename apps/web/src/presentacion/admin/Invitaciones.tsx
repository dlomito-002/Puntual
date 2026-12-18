import type { InvitacionPendiente } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { type DatosInvitacion, invitar } from "../../datos/admin.js";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { CLAVE_INVITACIONES } from "./consultas.js";
import { InvitacionesPendientes } from "./InvitacionesPendientes.js";
import { SelectorCentro } from "./SelectorCentro.js";

const VACIA: DatosInvitacion = { email: "", nombre: "", rol: "empleado", centroCostoId: "" };

/** C3, lado del admin. */
export function Invitaciones() {
  const cliente = useQueryClient();
  const [datos, setDatos] = useState(VACIA);
  const cambiar = (cambios: Partial<DatosInvitacion>): void => setDatos((previos) => ({ ...previos, ...cambios }));
  const enviar = useMutation({
    mutationFn: invitar,
    onSuccess: () => setDatos(VACIA),
    onSettled: () => cliente.invalidateQueries({ queryKey: CLAVE_INVITACIONES }),
  });
  /**
   * Rellena el formulario en vez de enviar: la invitación nueva sustituye a la
   * anterior y, si el correo falla, aquí siguen los datos para reintentarlo.
   */
  const reenviar = ({ email, nombre, rol, centroCostoId }: InvitacionPendiente): void => {
    enviar.reset();
    setDatos({ email, nombre, rol, centroCostoId });
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <Titulo>Invitar</Titulo>
      {enviar.isSuccess && (
        <Aviso tipo="exito">Invitación enviada a {enviar.variables.email}. El enlace caduca en 3 días.</Aviso>
      )}
      <Formulario
        boton="Enviar invitación"
        textoEnviando="Enviando el correo…"
        enviando={enviar.isPending}
        error={enviar.error}
        alEnviar={() => enviar.mutate(datos)}
      >
        {/* Bloqueado mientras se envía: lo que se escribiera se perdería al terminar. */}
        <fieldset className="pila sin-marco" disabled={enviar.isPending}>
          <Campo
            etiqueta="Correo"
            type="email"
            autoComplete="off"
            valor={datos.email}
            alCambiar={(email) => cambiar({ email })}
          />
          <Campo
            etiqueta="Nombre completo"
            autoComplete="off"
            maxLength={160}
            valor={datos.nombre}
            alCambiar={(nombre) => cambiar({ nombre })}
          />
          <fieldset className="opciones">
            <legend>Rol</legend>
            <label>
              <input
                type="radio"
                name="rol"
                checked={datos.rol === "empleado"}
                onChange={() => cambiar({ rol: "empleado" })}
              />{" "}
              Empleado
            </label>
            <label>
              <input type="radio" name="rol" checked={datos.rol === "admin"} onChange={() => cambiar({ rol: "admin" })} />{" "}
              Administrador
            </label>
          </fieldset>
          {datos.rol === "admin" && (
            <p className="ayuda">Gestionará el centro que elijas y todos los que cuelgan de él.</p>
          )}
          <SelectorCentro valor={datos.centroCostoId} alCambiar={(centroCostoId) => cambiar({ centroCostoId })} />
        </fieldset>
      </Formulario>
      <InvitacionesPendientes
        alReenviar={reenviar}
        bloqueadas={enviar.isPending}
        hayBorrador={datos.email !== "" || datos.nombre !== ""}
      />
    </>
  );
}
