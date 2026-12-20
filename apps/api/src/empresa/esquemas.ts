import { PRECISION_GPS_MAXIMA, PRECISION_GPS_MINIMA } from "@carrousel/esquemas";
import { z } from "zod";

/** C7. Lo que no se envía se queda como está. La zona se comprueba aparte, para decir qué falla. */
export const esquemaConfigurarEmpresa = z.strictObject({
  zonaHoraria: z.string().optional(),
  precisionGpsMaxima: z.int().min(PRECISION_GPS_MINIMA).max(PRECISION_GPS_MAXIMA).optional(),
});

export type CambiosEmpresa = z.infer<typeof esquemaConfigurarEmpresa>;
