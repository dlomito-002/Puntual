package com.carrousel.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Objects;

/**
 * El paso entre la app y el navegador del teléfono (RNF-08): los enlaces de los
 * correos se abren aquí, y entrar con Google, que no admite un WebView, sale al
 * navegador y vuelve. Lo llama `apps/web/src/datos/nativo.ts`.
 */
@CapacitorPlugin(name = "Enlaces")
public class Enlaces extends Plugin {

    /**
     * Llega al abrir la app con un enlace y también con ella abierta. Cualquier app
     * puede enviar aquí una dirección: solo se abren las nuestras.
     */
    @Override
    protected void handleOnNewIntent(Intent intento) {
        String enlace = intento.getDataString();
        // Con un WebView demasiado viejo se queda la página que pide actualizarlo.
        if (enlace != null && esDeLaApp(enlace) && getBridge().isMinimumWebViewInstalled()) {
            getBridge().getWebView().loadUrl(enlace);
        }
    }

    /** Encima de la app: al volver a ella, se cierra. */
    @PluginMethod
    public void abrirEnNavegador(PluginCall llamada) {
        String url = llamada.getString("url", "");
        if (!esDeLaApp(url)) {
            llamada.reject("Solo abre direcciones de la app");
            return;
        }
        try {
            new CustomTabsIntent.Builder().build().launchUrl(getActivity(), Uri.parse(url));
            llamada.resolve();
        } catch (ActivityNotFoundException error) {
            llamada.reject("El teléfono no tiene navegador", error);
        }
    }

    /** Compara el origen entero, con el puerto y sin usuario ni contraseña. */
    private boolean esDeLaApp(String url) {
        Uri direccion = Uri.parse(url);
        Uri app = Uri.parse(getBridge().getAppUrl());
        return (
            Objects.equals(direccion.getScheme(), app.getScheme()) &&
            Objects.equals(direccion.getEncodedAuthority(), app.getEncodedAuthority())
        );
    }
}
