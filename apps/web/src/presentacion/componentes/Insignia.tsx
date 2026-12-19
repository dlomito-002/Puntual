/** Número de cosas que esperan. Con ninguna no se ve. */
export const Insignia = ({ cantidad }: { cantidad: number }) =>
  cantidad > 0 && (
    <span className="insignia">
      {cantidad} <span className="solo-lectores">{cantidad === 1 ? "pendiente" : "pendientes"}</span>
    </span>
  );
