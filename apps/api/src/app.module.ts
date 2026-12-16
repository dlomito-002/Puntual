import { type DynamicModule, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { GuardSesion } from "./autenticacion/guard-sesion.js";
import { SesionesRepositorio } from "./autenticacion/sesiones.repositorio.js";
import { BASE_DATOS, BaseDatos } from "./base-datos/base-datos.js";
import { EnvolverRespuesta } from "./comun/envolver-respuesta.js";
import { FiltroErrores } from "./comun/filtro-errores.js";
import type { Configuracion } from "./configuracion/configuracion.js";
import { SaludController } from "./salud/salud.controller.js";
import { YoController } from "./yo/yo.controller.js";
import { YoRepositorio } from "./yo/yo.repositorio.js";

@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(BASE_DATOS) private readonly db: BaseDatos) {}

  static con(configuracion: Configuracion): DynamicModule {
    return {
      module: AppModule,
      controllers: [SaludController, YoController],
      providers: [
        { provide: BASE_DATOS, useValue: new BaseDatos(configuracion.urlBaseDatos) },
        SesionesRepositorio,
        YoRepositorio,
        { provide: APP_GUARD, useClass: GuardSesion },
        { provide: APP_FILTER, useClass: FiltroErrores },
        { provide: APP_INTERCEPTOR, useClass: EnvolverRespuesta },
      ],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.db.cerrar();
  }
}
