package com.carrousel.app;

import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Set;

/**
 * Se registra con el nombre del complemento `WebView` de Capacitor para ocupar su
 * lugar: no se puede apagar por configuración y dejaría que un script de la página
 * cambiara, también para los siguientes arranques, de dónde salen los archivos.
 */
@CapacitorPlugin(name = "WebView")
public class Navegacion extends Plugin {

    private static final Set<String> ESQUEMAS = Set.of("https", "http", "blob", "mailto", "tel");

    /** `true` no abre nada; `null` deja decidir a Capacitor: la app dentro y lo demás en el navegador. */
    @Override
    public Boolean shouldOverrideLoad(Uri direccion) {
        String esquema = direccion.getScheme();
        return esquema != null && ESQUEMAS.contains(esquema) ? null : true;
    }
}
