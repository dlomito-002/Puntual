package com.carrousel.app;

import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.CookieManager;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** Con mala cobertura no se retiene más: Android daría la app por bloqueada. */
    private static final long ARRANQUE_MAXIMO_MS = 4_000;

    private boolean paginaVisible = false;
    private boolean huboError = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen arranque = SplashScreen.installSplashScreen(this);
        long inicio = SystemClock.uptimeMillis();
        arranque.setKeepOnScreenCondition(() -> !paginaVisible && SystemClock.uptimeMillis() - inicio < ARRANQUE_MAXIMO_MS);
        bridgeBuilder.addWebViewListener(
            new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView vista, String url) {
                    paginaVisible = true;
                    if (esSinConexion(url)) {
                        huboError = true;
                    } else if (huboError) {
                        // Al recuperar la conexión, que «atrás» no vuelva a la página de error.
                        huboError = false;
                        vista.clearHistory();
                    }
                }
            }
        );
        registerPlugin(Fondo.class);
        registerPlugin(Navegacion.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge == null) {
            // Sin WebView en el teléfono, Capacitor enseña su propio aviso.
            paginaVisible = true;
            return;
        }
        getOnBackPressedDispatcher().addCallback(this, atras);
    }

    /** El botón atrás recorre las pantallas de la web; en la primera, o sin conexión, sale de la app sin cerrarla. */
    private final OnBackPressedCallback atras = new OnBackPressedCallback(true) {
        @Override
        public void handleOnBackPressed() {
            WebView vista = bridge.getWebView();
            if (vista.canGoBack() && !esSinConexion(vista.getUrl())) {
                vista.goBack();
            } else {
                moveTaskToBack(true);
            }
        }
    };

    private boolean esSinConexion(String url) {
        return url != null && url.equals(bridge.getErrorUrl());
    }

    /** El WebView tarda en guardar las cookies: si la app se cierra antes, habría que volver a iniciar sesión. */
    @Override
    public void onPause() {
        super.onPause();
        if (bridge != null) {
            CookieManager.getInstance().flush();
        }
    }
}
