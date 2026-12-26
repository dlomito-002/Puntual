/**
 * Pantallas de la web a las que se llega desde fuera: los enlaces de los correos y
 * la vuelta de Google a la APK. Las usan la API, la web y la APK, que las abre
 * dentro (`AndroidManifest.xml`): cambiar una deja sin efecto los enlaces enviados
 * y las APK instaladas.
 */
export const ENLACES = {
  invitacion: "/invitacion",
  restablecer: "/restablecer-contrasena",
  confirmarCorreo: "/confirmar-correo",
  volverDeGoogle: "/acceso/app",
} as const;

/**
 * Identificador de la app Android. Provisional: hay que fijarlo antes de repartir la
 * primera APK. Al cambiarlo (también en `build.gradle`), Android la trata como otra app.
 */
export const ID_APP = "com.carrousel.app";
