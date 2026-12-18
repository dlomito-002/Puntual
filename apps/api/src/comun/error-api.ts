import { CODIGOS_ERROR, type CodigoError } from "@carrousel/esquemas";

export { CODIGOS_ERROR, type CodigoError };

export class ErrorApi extends Error {
  readonly estadoHttp: number;
  readonly codigo: CodigoError;

  constructor(estadoHttp: number, codigo: CodigoError, mensaje: string = CODIGOS_ERROR[codigo]) {
    super(mensaje);
    this.name = "ErrorApi";
    this.estadoHttp = estadoHttp;
    this.codigo = codigo;
  }
}
