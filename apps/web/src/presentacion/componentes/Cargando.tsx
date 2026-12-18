import { AvisoError } from "./Aviso.js";

export const Cargando = () => (
  <p className="cargando" role="status">
    Cargando…
  </p>
);

export const FalloDeCarga = ({ error, reintentar }: { error: Error; reintentar: () => void }) => (
  <div className="pila">
    <AvisoError error={error} />
    <button type="button" className="boton boton-secundario" onClick={reintentar}>
      Reintentar
    </button>
  </div>
);
