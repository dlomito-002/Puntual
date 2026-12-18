import { useQuery } from "@tanstack/react-query";
import { consultarMiPerfil } from "../../datos/acceso.js";

export const useMiPerfil = () => useQuery({ queryKey: ["mi-perfil"], queryFn: consultarMiPerfil });
