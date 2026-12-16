import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from "@nestjs/common";
import { map, type Observable } from "rxjs";
import { exito, type Respuesta } from "./respuesta.js";

/** Envuelve cada respuesta correcta en { ok: true, datos }. */
@Injectable()
export class EnvolverRespuesta<T> implements NestInterceptor<T, Respuesta<T>> {
  intercept(_contexto: ExecutionContext, siguiente: CallHandler<T>): Observable<Respuesta<T>> {
    return siguiente.handle().pipe(map((datos) => exito(datos)));
  }
}
