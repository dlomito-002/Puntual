import { type DynamicModule, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { AutenticacionController } from "./autenticacion/autenticacion.controller.js";
import { Contrasenas } from "./autenticacion/contrasenas.js";
import { CuentasRepositorio } from "./autenticacion/cuentas.repositorio.js";
import { GuardSesion } from "./autenticacion/guard-sesion.js";
import {
  ENLACES_RECUPERACION_POR_VENTANA,
  LIMITADOR_INTENTOS,
  LIMITADOR_RECUPERACION,
  LimitadorIntentos,
} from "./autenticacion/limitador-intentos.js";
import { RecuperacionController } from "./autenticacion/recuperacion.controller.js";
import { RecuperacionRepositorio } from "./autenticacion/recuperacion.repositorio.js";
import { ResolutorSesion } from "./autenticacion/resolutor-sesion.js";
import { SesionesRepositorio } from "./autenticacion/sesiones.repositorio.js";
import { BASE_DATOS, BaseDatos } from "./base-datos/base-datos.js";
import { EnvolverRespuesta } from "./comun/envolver-respuesta.js";
import { FiltroErrores } from "./comun/filtro-errores.js";
import type { Configuracion } from "./configuracion/configuracion.js";
import { CONFIGURACION } from "./configuracion/token.js";
import { Cartero } from "./correo/cartero.js";
import { TRANSPORTE_CORREO, type TransporteCorreo } from "./correo/correo.js";
import { GoogleController } from "./google/google.controller.js";
import { GoogleRepositorio } from "./google/google.repositorio.js";
import { PROVEEDOR_GOOGLE, type ProveedorGoogle } from "./google/proveedor.js";
import { SaludController } from "./salud/salud.controller.js";
import { YoController } from "./yo/yo.controller.js";
import { YoRepositorio } from "./yo/yo.repositorio.js";

@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(
    @Inject(BASE_DATOS) private readonly db: BaseDatos,
    @Inject(Cartero) private readonly cartero: Cartero,
  ) {}

  static con(
    configuracion: Configuracion,
    transporteCorreo: TransporteCorreo,
    proveedorGoogle: ProveedorGoogle | null,
  ): DynamicModule {
    return {
      module: AppModule,
      controllers: [SaludController, YoController, AutenticacionController, RecuperacionController, GoogleController],
      providers: [
        { provide: CONFIGURACION, useValue: configuracion },
        { provide: BASE_DATOS, useValue: new BaseDatos(configuracion.urlBaseDatos) },
        SesionesRepositorio,
        CuentasRepositorio,
        ResolutorSesion,
        Contrasenas,
        { provide: LIMITADOR_INTENTOS, useValue: new LimitadorIntentos(configuracion.intentosFallidosPorCuenta) },
        { provide: LIMITADOR_RECUPERACION, useValue: new LimitadorIntentos(ENLACES_RECUPERACION_POR_VENTANA) },
        RecuperacionRepositorio,
        { provide: TRANSPORTE_CORREO, useValue: transporteCorreo },
        Cartero,
        { provide: PROVEEDOR_GOOGLE, useValue: proveedorGoogle },
        GoogleRepositorio,
        YoRepositorio,
        { provide: APP_GUARD, useClass: GuardSesion },
        { provide: APP_FILTER, useClass: FiltroErrores },
        { provide: APP_INTERCEPTOR, useClass: EnvolverRespuesta },
      ],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.cartero.vaciar();
    await this.db.cerrar();
  }
}
