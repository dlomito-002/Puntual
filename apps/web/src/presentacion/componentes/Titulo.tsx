import { useEffect, useRef } from "react";

/** Encabezado de la pantalla. Al cambiar de pantalla recibe el foco, para que el lector la anuncie. */
export function Titulo({ children }: { children: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${children} · Carrousel`;
    if (document.activeElement === document.body) {
      ref.current?.focus({ preventScroll: true });
    }
  }, [children]);
  return (
    <h1 ref={ref} tabIndex={-1}>
      {children}
    </h1>
  );
}
