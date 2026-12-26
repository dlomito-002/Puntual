import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { ErrorServidor } from "../../datos/cliente.js";
import { type VueltaDeGoogle, vueltaDeGoogle } from "../../datos/fragmento.js";
import { canjearCodigo, enlaceALaApk } from "../../datos/google-app.js";
import { enLaApk } from "../../datos/nativo.js";
import { Cargando, FalloDeCarga } from "../componentes/Cargando.js";
import { PaginaSimple } from "../componentes/PaginaSimple.js";
import { useFijarEstado } from "../consultas.js";
import { RUTAS } from "../rutas.js";
import { useBorrarFragmento } from "../useTokenDelEnlace.js";

/** RNF-08: aquí devuelve Google a quien empezó a entrar en la APK. */
export function VolverDeGoogle() {
  const { hash } = useLocation();
  const [vuelta, setVuelta] = useState(() => vueltaDeGoogle(hash));
  const [leido, setLeido] = useState(hash);
  if (hash !== "" && hash !== leido) {
    setLeido(hash);
    setVuelta(vueltaDeGoogle(hash));
  }
  // Un motivo no es secreto, y borrarlo desharía la navegación de `Fallo`.
  useBorrarFragmento("codigo" in vuelta);

  if (!enLaApk()) {
    return <SeguirEnLaApk vuelta={vuelta} />;
  }
  return "codigo" in vuelta ? <Canjear key={vuelta.codigo} codigo={vuelta.codigo} /> : <Fallo codigo={vuelta.error} />;
}

const Fallo = ({ codigo }: { codigo: string }) => <Navigate to={`${RUTAS.acceso}#error=${codigo}`} replace />;

function Canjear({ codigo }: { codigo: string }) {
  const navegar = useNavigate();
  const fijarEstado = useFijarEstado();
  const enviado = useRef(false);
  const [fallo, setFallo] = useState<Error | null>(null);
  const canje = useMutation({
    mutationFn: canjearCodigo,
    onSuccess: async (estado) => {
      await fijarEstado(estado);
      await navegar(RUTAS.inicio, { replace: true });
    },
    onError: setFallo,
  });
  const canjear = canje.mutate;

  // El código solo sirve una vez: que montar la pantalla dos veces no lo envíe dos.
  useEffect(() => {
    if (!enviado.current) {
      enviado.current = true;
      canjear(codigo);
    }
  }, [canjear, codigo]);

  if (fallo instanceof ErrorServidor && fallo.codigo !== "SIN_CONEXION") {
    return <Fallo codigo={fallo.codigo} />;
  }
  return (
    <PaginaSimple titulo="Entrar con Google">
      {fallo === null ? (
        <Cargando />
      ) : (
        <FalloDeCarga
          error={fallo}
          reintentar={() => {
            setFallo(null);
            canjear(codigo);
          }}
        />
      )}
    </PaginaSimple>
  );
}

/** El navegador no siempre salta solo a la app: a veces necesita que la persona toque un enlace. */
const SeguirEnLaApk = ({ vuelta }: { vuelta: VueltaDeGoogle }) => (
  <PaginaSimple titulo="Vuelve a la app">
    <p>Para terminar de entrar con Google, vuelve a la app de Carrousel.</p>
    <a className="boton" href={enlaceALaApk(vuelta)}>
      Abrir Carrousel
    </a>
  </PaginaSimple>
);
