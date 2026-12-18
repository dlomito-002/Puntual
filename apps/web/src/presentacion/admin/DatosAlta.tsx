import type { AltaPendiente } from "@carrousel/esquemas";

/** Lo que reciben las pantallas que resuelven un alta. */
export interface PropiedadesResolver {
  alta: AltaPendiente;
  alTerminar: (mensaje: string) => void;
  alVolver: () => void;
}

export const DatosAlta = ({ alta: { nombre, email, puesto } }: { alta: AltaPendiente }) => (
  <dl className="datos">
    <dt>Nombre</dt>
    <dd>{nombre}</dd>
    <dt>Correo</dt>
    <dd>{email}</dd>
    <dt>Puesto declarado</dt>
    <dd>{puesto}</dd>
  </dl>
);
