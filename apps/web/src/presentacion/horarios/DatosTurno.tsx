import type { Turno } from "@carrousel/esquemas";
import { avisoNocturno } from "./semana.js";

export function DatosTurno({ turno }: { turno: Turno }) {
  const { dia, entrada, salida, toleranciaEntrada, toleranciaSalida } = turno;
  const nocturno = avisoNocturno(dia, turno);
  return (
    <>
      <p className="turno">
        {entrada} – {salida}
      </p>
      <p className="ayuda">
        Tolerancia: {toleranciaEntrada} min al entrar y {toleranciaSalida} min al salir
      </p>
      {nocturno && <p>{nocturno}</p>}
    </>
  );
}
