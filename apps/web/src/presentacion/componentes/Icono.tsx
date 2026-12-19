const TRAZOS = {
  inicio: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  marcar: "M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  extras: "M11 4a8 8 0 1 0 8 8M11 8v4.5l3 2M18 2.5v6M15 5.5h6",
  equipo: "M8.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 19.5a6.5 6.5 0 0 1 13 0M15.5 4.2a3.5 3.5 0 0 1 0 6.6M17.5 13.5a6.5 6.5 0 0 1 4.5 6",
  perfil: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0",
  sol: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
  luna: "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z",
} as const;

export type NombreIcono = keyof typeof TRAZOS;

/** Decorativo: el texto o la etiqueta los pone quien lo usa. */
export const Icono = ({ nombre }: { nombre: NombreIcono }) => (
  <svg className="icono" viewBox="0 0 24 24" aria-hidden="true">
    <path d={TRAZOS[nombre]} />
  </svg>
);
