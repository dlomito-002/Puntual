import { esAdmin } from "@carrousel/esquemas";
import { Navigate, Route, Routes } from "react-router";
import { Acceso } from "./acceso/Acceso.js";
import { Alta } from "./acceso/Alta.js";
import { Bloqueado } from "./acceso/Bloqueado.js";
import { ConfirmarCorreo } from "./acceso/ConfirmarCorreo.js";
import { Invitacion } from "./acceso/Invitacion.js";
import { Recuperar } from "./acceso/Recuperar.js";
import { Registro } from "./acceso/Registro.js";
import { Restablecer } from "./acceso/Restablecer.js";
import { VolverDeGoogle } from "./acceso/VolverDeGoogle.js";
import { Altas } from "./admin/Altas.js";
import { Aprobaciones } from "./admin/Aprobaciones.js";
import { Cumplimiento } from "./admin/Cumplimiento.js";
import { Empresa } from "./admin/Empresa.js";
import { Equipo } from "./admin/Equipo.js";
import { Horarios } from "./admin/Horarios.js";
import { Invitaciones } from "./admin/Invitaciones.js";
import { Parques } from "./admin/Parques.js";
import { Personas } from "./admin/Personas.js";
import { Reporte } from "./admin/Reporte.js";
import { Armazon } from "./Armazon.js";
import { Cargando, FalloDeCarga } from "./componentes/Cargando.js";
import { PaginaSimple } from "./componentes/PaginaSimple.js";
import { useEstado } from "./consultas.js";
import { Perfil } from "./cuenta/Perfil.js";
import { MiHorario } from "./horarios/MiHorario.js";
import { HorasExtras } from "./horas-extras/HorasExtras.js";
import { Solicitar } from "./horas-extras/Solicitar.js";
import { Inicio } from "./inicio/Inicio.js";
import { Historial } from "./jornadas/Historial.js";
import { Marcar } from "./jornadas/Marcar.js";
import { RUTAS } from "./rutas.js";
import { useAvisos } from "./useAvisos.js";
import { useTokenCorreo } from "./useTokenDelEnlace.js";

/** Los enlaces que no dependen de la sesión van aparte. */
export const App = () => (
  <Routes>
    <Route path={RUTAS.invitacion} element={<Invitacion />} />
    <Route path={RUTAS.restablecer} element={<Restablecer />} />
    <Route path={RUTAS.volverDeGoogle} element={<VolverDeGoogle />} />
    <Route path="*" element={<SegunEstado />} />
  </Routes>
);

/** A5: el servidor dice en qué situación está la persona y la app muestra lo que corresponde. */
function SegunEstado() {
  const estado = useEstado();
  const { token, olvidar } = useTokenCorreo();
  useAvisos(estado.data?.estado === "activo" || estado.data?.estado === "sin_perfil");

  if (estado.isPending) {
    return <Cargando />;
  }
  if (!estado.data) {
    return (
      <PaginaSimple titulo="No se pudo abrir la app">
        <FalloDeCarga error={estado.error} reintentar={() => void estado.refetch()} />
      </PaginaSimple>
    );
  }
  switch (estado.data.estado) {
    case "sin_sesion":
      return (
        <Routes>
          <Route path={RUTAS.acceso} element={<Acceso confirmandoCorreo={token !== null} />} />
          <Route path={RUTAS.registro} element={<Registro />} />
          <Route path={RUTAS.recuperar} element={<Recuperar />} />
          <Route path="*" element={<Navigate to={RUTAS.acceso} replace />} />
        </Routes>
      );
    case "perfil_inactivo":
    case "empresa_inactiva":
      return <Bloqueado motivo={estado.data.estado} />;
    case "sin_perfil":
      return token === null ? (
        <Routes>
          <Route path={RUTAS.inicio} element={<Alta />} />
          <Route path="*" element={<Navigate to={RUTAS.inicio} replace />} />
        </Routes>
      ) : (
        <ConfirmarCorreo token={token} alTerminar={olvidar} />
      );
    case "activo":
      return token === null ? (
        <Routes>
          <Route element={<Armazon rol={estado.data.rol} />}>
            <Route path={RUTAS.inicio} element={<Inicio />} />
            <Route path={RUTAS.marcar} element={<Marcar />} />
            <Route path={RUTAS.horasExtras} element={<HorasExtras />} />
            <Route path={RUTAS.solicitarHoras} element={<Solicitar />} />
            <Route path={RUTAS.ajustes} element={<Historial />} />
            <Route path={RUTAS.miHorario} element={<MiHorario />} />
            {esAdmin(estado.data.rol) && (
              <>
                <Route path={RUTAS.equipo} element={<Equipo rol={estado.data.rol} />} />
                <Route path={RUTAS.aprobaciones} element={<Aprobaciones />} />
                <Route path={RUTAS.altas} element={<Altas />} />
                <Route path={RUTAS.cumplimiento} element={<Cumplimiento />} />
                <Route path={RUTAS.reporte} element={<Reporte />} />
                <Route path={RUTAS.horarios} element={<Horarios />} />
                <Route path={RUTAS.invitaciones} element={<Invitaciones rol={estado.data.rol} />} />
              </>
            )}
            {estado.data.rol === "superadmin" && (
              <>
                <Route path={RUTAS.parques} element={<Parques />} />
                <Route path={RUTAS.personas} element={<Personas />} />
                <Route path={RUTAS.empresa} element={<Empresa />} />
              </>
            )}
            <Route path={RUTAS.perfil} element={<Perfil />} />
          </Route>
          <Route path="*" element={<Navigate to={RUTAS.inicio} replace />} />
        </Routes>
      ) : (
        <ConfirmarCorreo token={token} alTerminar={olvidar} />
      );
  }
}
