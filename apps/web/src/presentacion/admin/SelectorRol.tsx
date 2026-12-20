import type { Rol } from "@carrousel/esquemas";
import { NOMBRE_ROL } from "../roles.js";

const AYUDA_ROL: Partial<Record<Rol, string>> = {
  admin: "Gestionará el centro que elijas y todos los que cuelgan de él.",
  superadmin: "Gestionará toda la empresa y su configuración, sea cual sea el centro que elijas.",
};

interface Propiedades {
  ofrecidos: readonly Rol[];
  valor: Rol;
  alCambiar: (rol: Rol) => void;
}

/** Rol de una persona, con lo que implica el elegido. */
export const SelectorRol = ({ ofrecidos, valor, alCambiar }: Propiedades) => (
  <>
    <fieldset className="opciones">
      <legend>Rol</legend>
      {ofrecidos.map((rol) => (
        <label key={rol}>
          <input type="radio" name="rol" checked={valor === rol} onChange={() => alCambiar(rol)} /> {NOMBRE_ROL[rol]}
        </label>
      ))}
    </fieldset>
    {AYUDA_ROL[valor] && <p className="ayuda">{AYUDA_ROL[valor]}</p>}
  </>
);
