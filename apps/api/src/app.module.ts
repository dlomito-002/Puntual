import { type DynamicModule, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { AltasController } from "./altas/altas.controller.js";
import { AltasRepositorio } from "./altas/altas.repositorio.js";
import { SolicitarAltaController } from "./altas/solicitar-alta.controller.js";
import { AutenticacionController } from "./autenticacion/autenticacion.controller.js";
import { Contrasenas } from "./autenticacion/contrasenas.js";
import { CuentasRepositorio } from "./autenticacion/cuentas.repositorio.js";
import { GuardSesion } from "./autenticacion/guard-sesion.js";
import {
  CODIGOS_EMPRESA_FALLIDOS,
  ENLACES_RECUPERACION_POR_VENTANA,
  ENLACES_VERIFICACION_POR_DIA,
  ENTRADAS_POR_VENTANA,
  INVITACIONES_POR_ADMIN,
  INVITACIONES_POR_CORREO,
  LIMITADOR_CODIGOS_EMPRESA,
  LIMITADOR_ENTRADAS,
  LIMITADOR_INTENTOS,
  LIMITADOR_INVITACIONES_ADMIN,
  LIMITADOR_INVITACIONES_CORREO,
  LIMITADOR_RECUPERACION,
  LIMITADOR_SOLICITUDES,
  LIMITADOR_VERIFICACION,
  LimitadorIntentos,
  SOLICITUDES_POR_VENTANA,
  VENTANA_VERIFICACION_MS,
} from "./autenticacion/limitador-intentos.js";
import { RecuperacionController } from "./autenticacion/recuperacion.controller.js";
import { RecuperacionRepositorio } from "./autenticacion/recuperacion.repositorio.js";
import { ResolutorSesion } from "./autenticacion/resolutor-sesion.js";
import { SesionesRepositorio } from "./autenticacion/sesiones.repositorio.js";
import { Avisos } from "./avisos/avisos.js";
import { AvisosController } from "./avisos/avisos.controller.js";
import { BASE_DATOS, BaseDatos } from "./base-datos/base-datos.js";
import { CentrosController } from "./centros/centros.controller.js";
import { EnvolverRespuesta } from "./comun/envolver-respuesta.js";
import { FiltroErrores } from "./comun/filtro-errores.js";
import type { Configuracion } from "./configuracion/configuracion.js";
import { CONFIGURACION } from "./configuracion/token.js";
import { Cartero } from "./correo/cartero.js";
import { TRANSPORTE_CORREO, type TransporteCorreo } from "./correo/correo.js";
import { EmpresaController } from "./empresa/empresa.controller.js";
import { EmpresaRepositorio } from "./empresa/empresa.repositorio.js";
import { GoogleController } from "./google/google.controller.js";
import { GoogleRepositorio } from "./google/google.repositorio.js";
import { PROVEEDOR_GOOGLE, type ProveedorGoogle } from "./google/proveedor.js";
import { AceptarInvitacionController } from "./invitaciones/aceptar-invitacion.controller.js";
import { InvitacionesController } from "./invitaciones/invitaciones.controller.js";
import { InvitacionesRepositorio } from "./invitaciones/invitaciones.repositorio.js";
import { AjustesController } from "./jornadas/ajustes.controller.js";
import { AjustesRepositorio } from "./jornadas/ajustes.repositorio.js";
import { CumplimientoController } from "./jornadas/cumplimiento.controller.js";
import { CumplimientoRepositorio } from "./jornadas/cumplimiento.repositorio.js";
import { DetectadasController } from "./jornadas/detectadas.controller.js";
import { DetectadasRepositorio } from "./jornadas/detectadas.repositorio.js";
import { JornadasController } from "./jornadas/jornadas.controller.js";
import { JornadasRepositorio } from "./jornadas/jornadas.repositorio.js";
import { EquipoController } from "./equipo/equipo.controller.js";
import { HorariosController } from "./horarios/horarios.controller.js";
import { HorariosRepositorio } from "./horarios/horarios.repositorio.js";
import { ParquesController } from "./parques/parques.controller.js";
import { ParquesEmpresaController } from "./parques/parques-empresa.controller.js";
import { ParquesEmpresaRepositorio } from "./parques/parques-empresa.repositorio.js";
import { PersonasController } from "./personas/personas.controller.js";
import { PersonasRepositorio } from "./personas/personas.repositorio.js";
import { PuestosController } from "./puestos/puestos.controller.js";
import { SaludController } from "./salud/salud.controller.js";
import { ReporteController } from "./solicitudes/reporte.controller.js";
import { ReporteRepositorio } from "./solicitudes/reporte.repositorio.js";
import { SolicitudesController } from "./solicitudes/solicitudes.controller.js";
import { SolicitudesRepositorio } from "./solicitudes/solicitudes.repositorio.js";
import { VerificacionController } from "./verificacion/verificacion.controller.js";
import { VerificacionRepositorio } from "./verificacion/verificacion.repositorio.js";
import { VerificadorCorreo } from "./verificacion/verificador-correo.js";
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
      controllers: [
        SaludController,
        YoController,
        AutenticacionController,
        RecuperacionController,
        GoogleController,
        InvitacionesController,
        AceptarInvitacionController,
        CentrosController,
        PuestosController,
        SolicitarAltaController,
        VerificacionController,
        ParquesController,
        JornadasController,
        AjustesController,
        CumplimientoController,
        DetectadasController,
        AltasController,
        SolicitudesController,
        ReporteController,
        EquipoController,
        HorariosController,
        ParquesEmpresaController,
        PersonasController,
        EmpresaController,
        AvisosController,
      ],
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
        { provide: LIMITADOR_INVITACIONES_CORREO, useValue: new LimitadorIntentos(INVITACIONES_POR_CORREO) },
        { provide: LIMITADOR_INVITACIONES_ADMIN, useValue: new LimitadorIntentos(INVITACIONES_POR_ADMIN) },
        InvitacionesRepositorio,
        { provide: LIMITADOR_CODIGOS_EMPRESA, useValue: new LimitadorIntentos(CODIGOS_EMPRESA_FALLIDOS) },
        AltasRepositorio,
        { provide: LIMITADOR_VERIFICACION, useValue: new LimitadorIntentos(ENLACES_VERIFICACION_POR_DIA, VENTANA_VERIFICACION_MS) },
        VerificacionRepositorio,
        VerificadorCorreo,
        { provide: LIMITADOR_ENTRADAS, useValue: new LimitadorIntentos(ENTRADAS_POR_VENTANA) },
        JornadasRepositorio,
        AjustesRepositorio,
        CumplimientoRepositorio,
        DetectadasRepositorio,
        { provide: LIMITADOR_SOLICITUDES, useValue: new LimitadorIntentos(SOLICITUDES_POR_VENTANA) },
        SolicitudesRepositorio,
        ReporteRepositorio,
        HorariosRepositorio,
        ParquesEmpresaRepositorio,
        PersonasRepositorio,
        EmpresaRepositorio,
        Avisos,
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
