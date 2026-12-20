import { type InvitacionPendiente, type Rol, ROLES } from "@carrousel/esquemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { type DatosInvitacion, invitar } from "../../datos/admin.js";
import { Aviso } from "../componentes/Aviso.js";
import { Campo } from "../componentes/Campo.js";
import { Formulario } from "../componentes/Formulario.js";
import { Titulo } from "../componentes/Titulo.js";
import { NOMBRE_ROL } from "../roles.js";
import { CLAVE_INVITACIONES } from "./consultas.js";
import { InvitacionesPendientes } from "./InvitacionesPendientes.js";
import { SelectorCentro } from "./SelectorCentro.js";

const VACIA: DatosInvitacion = { email: "", nombre: "", rol: "empleado", centroCostoId: "" };

const AYUDA_ROL: Partial<Record<Rol, string>> = {
  admin: "Gestionará el centro que elijas y todos los que cuelgan de él.",
  superadmin: "Gestionará toda la empresa y su configuración, sea cual sea el centro que elijas.",
};

/** C3, lado del admin. Solo un super admin puede invitar a otro. */
export function Invitaciones({ rol: miRol }: { rol: Rol }) {
  const ofrecidos = ROLES.filter((rol) => rol !== "superadmin" || miRol === "superadmin");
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
            {ofrecidos.map((rol) => (
              <label key={rol}>
                <input type="radio" name="rol" checked={datos.rol === rol} onChange={() => cambiar({ rol })} /> {NOMBRE_ROL[rol]}
              </label>
            ))}
          </fieldset>
          {AYUDA_ROL[datos.rol] && <p className="ayuda">{AYUDA_ROL[datos.rol]}</p>}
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
