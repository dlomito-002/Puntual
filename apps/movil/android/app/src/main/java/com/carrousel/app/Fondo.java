package com.carrousel.app;

import android.content.res.Configuration;
import android.view.View;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * El color que se ve mientras llega la web y, en los WebView anteriores al 140,
 * detrás de la hora y de la barra de gestos. Sigue el tema elegido en la app,
 * que puede no ser el del teléfono. Lo llama `apps/web/src/datos/nativo.ts`.
 */
@CapacitorPlugin(name = "Fondo")
public class Fondo extends Plugin {

    private String tema = "automatico";

    @Override
    public void load() {
        pintar();
    }

    @PluginMethod
    public void fijar(PluginCall llamada) {
        String pedido = llamada.getString("tema", "automatico");
        getBridge().executeOnMainThread(() -> {
            tema = pedido;
            pintar();
            llamada.resolve();
        });
    }

    /**
     * El teléfono giró o pasó de claro a oscuro. SystemBars lo repinta entonces con
     * el color del sistema, en un `post`: hay que ir después del suyo.
     */
    @Override
    protected void handleOnConfigurationChanged(Configuration nueva) {
        View ventana = getActivity().getWindow().getDecorView();
        ventana.post(() -> ventana.post(this::pintar));
    }

    private void pintar() {
        Configuration configuracion = new Configuration(getActivity().getResources().getConfiguration());
        int noche = switch (tema) {
            case "oscuro" -> Configuration.UI_MODE_NIGHT_YES;
            case "claro" -> Configuration.UI_MODE_NIGHT_NO;
            default -> configuracion.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        };
        configuracion.uiMode = (configuracion.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) | noche;
        int color = getActivity().createConfigurationContext(configuracion).getColor(R.color.fondo);
        getActivity().getWindow().getDecorView().setBackgroundColor(color);
        getBridge().getWebView().setBackgroundColor(color);
    }
}
