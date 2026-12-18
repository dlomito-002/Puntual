import { QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState } from "react";
import { guardarTema, leerTema, type Tema } from "../datos/tema.js";
import { crearClienteConsultas } from "./consultas.js";
import { ContextoTema } from "./tema.js";

export function Proveedores({ children }: { children: ReactNode }) {
  const [cliente] = useState(crearClienteConsultas);
  const [tema, setTema] = useState<Tema>(leerTema);
  const control = useMemo(
    () => ({
      tema,
      elegir: (nuevo: Tema) => {
        guardarTema(nuevo);
        setTema(nuevo);
      },
    }),
    [tema],
  );
  return (
    <QueryClientProvider client={cliente}>
      <ContextoTema value={control}>{children}</ContextoTema>
    </QueryClientProvider>
  );
}
