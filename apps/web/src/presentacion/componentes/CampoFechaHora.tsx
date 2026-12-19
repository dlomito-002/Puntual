import { Campo } from "./Campo.js";

interface Propiedades {
  etiqueta: string;
  required?: boolean;
  valor: string;
  alCambiar: (valor: string) => void;
}

/** RN-33. Sin el máximo, el navegador admite años de seis cifras. */
export const CampoFechaHora = (propiedades: Propiedades) => (
  <Campo type="datetime-local" max="9999-12-31T23:59" ayuda="En la hora de tu empresa." {...propiedades} />
);
