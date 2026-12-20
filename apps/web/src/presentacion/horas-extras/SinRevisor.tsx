import type { MiPerfil } from "@carrousel/esquemas";
import { Link } from "react-router";
import { Aviso } from "../componentes/Aviso.js";
import { RUTAS } from "../rutas.js";

/** RN-28: nadie revisa sus propias horas extras. Si no hay otro admin que pueda, lo avisa. */
export function SinRevisor({ perfil: { rol, tieneRevisor } }: { perfil: MiPerfil }) {
  if (tieneRevisor) {
    return null;
  }
  if (rol === "empleado") {
    return (
      <Aviso tipo="info">
        Ahora no hay ningún administrador que pueda revisar tus solicitudes. Puedes enviarlas: quedarán pendientes hasta que
        lo haya.
      </Aviso>
    );
  }
  const esSuperadmin = rol === "superadmin";
  return (
    <div className="pila">
      <Aviso tipo="info">
        Nadie puede revisar tus horas extras: no hay otro administrador en tu centro de costo ni por encima.{" "}
        {esSuperadmin ? "Invita a otro super administrador." : "Invita a otro a tu mismo centro."}
      </Aviso>
      <Link className="boton boton-secundario" to={RUTAS.invitaciones}>
        {esSuperadmin ? "Invitar a otro super administrador" : "Invitar a otro administrador"}
      </Link>
    </div>
  );
}
