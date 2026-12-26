import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { guardarTokenCorreo, leerTokenCorreo } from "../datos/token-correo.js";
import { tokenDelFragmento } from "../datos/fragmento.js";
import { RUTAS } from "./rutas.js";

/** Quita el fragmento de la URL: el token no debe quedar en el historial. */
export function useBorrarFragmento(activo: boolean): void {
  const { pathname, hash } = useLocation();
  const navegar = useNavigate();
  useEffect(() => {
    if (activo && hash !== "") {
      void navegar(pathname, { replace: true });
    }
  }, [activo, hash, pathname, navegar]);
}

/** Token de un enlace de correo. Solo vive mientras la pantalla esté abierta. */
export function useTokenDelEnlace(): string | null {
  const recibido = tokenDelFragmento(useLocation().hash);
  const [token, setToken] = useState(recibido);
  if (recibido !== null && recibido !== token) {
    setToken(recibido);
  }
  useBorrarFragmento(true);
  return token;
}

/** Token para confirmar el correo: espera a que la persona inicie sesión. */
export function useTokenCorreo(): { token: string | null; olvidar: () => void } {
  const { pathname, hash } = useLocation();
  const enSuRuta = pathname === RUTAS.confirmarCorreo;
  const recibido = enSuRuta ? tokenDelFragmento(hash) : null;
  const [token, setToken] = useState(() => recibido ?? leerTokenCorreo());
  if (recibido !== null && recibido !== token) {
    setToken(recibido);
  }
  useEffect(() => {
    if (recibido !== null) {
      guardarTokenCorreo(recibido);
    }
  }, [recibido]);
  useBorrarFragmento(enSuRuta);
  return {
    token,
    olvidar: () => {
      guardarTokenCorreo(null);
      setToken(null);
    },
  };
}
