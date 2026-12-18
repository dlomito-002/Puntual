import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { Titulo } from "../componentes/Titulo.js";
import { useMiPerfil } from "../cuenta/useMiPerfil.js";

export function Inicio() {
  const perfil = useMiPerfil();
  return (
    <>
      <Titulo>Inicio</Titulo>
      {perfil.isPending && <Cargando />}
      {perfil.isError && !perfil.data && <FalloDeCarga error={perfil.error} reintentar={() => void perfil.refetch()} />}
      {perfil.data && (
        <p>
          Hola, {perfil.data.nombreCompleto}. Estás en <strong>{perfil.data.empresa.nombre}</strong>.
        </p>
      )}
    </>
  );
}
