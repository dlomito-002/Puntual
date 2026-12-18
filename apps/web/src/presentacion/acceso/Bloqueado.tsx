import { BotonSalir } from "../componentes/BotonSalir.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";

const MOTIVOS = {
  perfil_inactivo: "Tu perfil está desactivado. Si crees que es un error, habla con tu administrador.",
  empresa_inactiva: "El acceso de tu empresa está desactivado. Habla con tu administrador.",
} as const;

/** A5. */
export const Bloqueado = ({ motivo }: { motivo: keyof typeof MOTIVOS }) => (
  <PaginaSimple titulo="Acceso bloqueado">
    <p>{MOTIVOS[motivo]}</p>
    <BotonSalir />
  </PaginaSimple>
);
