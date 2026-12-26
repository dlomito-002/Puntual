package com.carrousel.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.widget.Toast;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.TimeUnit;

/**
 * Guarda el CSV del reporte (C8): un WebView no descarga enlaces `blob:`. La
 * persona elige dónde en la pantalla de Android, así que no hace falta ningún
 * permiso. Lo llama `apps/web/src/datos/nativo.ts`.
 */
@CapacitorPlugin(name = "Archivos")
public class Archivos extends Plugin {

    private static final String TIPO_CSV = "text/csv";
    private static final long ESPERA_MAXIMA_MS = TimeUnit.HOURS.toMillis(1);

    /**
     * El contenido espera aquí, y no en memoria, mientras se elige dónde: Android puede
     * cerrar la app entre tanto, y al volver el archivo elegido se quedaría vacío.
     */
    private File pendiente() {
        return new File(getContext().getCacheDir(), "pendiente.csv");
    }

    /**
     * Si se cerró la app a mitad y nunca se volvió, no se queda en el teléfono: lleva nombres
     * y horas. Uno reciente no se toca, porque puede estar a punto de llegar dónde guardarlo.
     */
    @Override
    public void load() {
        if (System.currentTimeMillis() - pendiente().lastModified() > ESPERA_MAXIMA_MS) {
            descartar();
        }
    }

    @PluginMethod
    public void guardarCsv(PluginCall llamada) {
        String nombre = llamada.getString("nombre");
        String contenido = llamada.getString("contenido");
        if (nombre == null || contenido == null) {
            llamada.reject("Faltan el nombre o el contenido");
            return;
        }
        Intent elegirDonde = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(TIPO_CSV)
            .putExtra(Intent.EXTRA_TITLE, nombre);
        try {
            Files.write(pendiente().toPath(), contenido.getBytes(StandardCharsets.UTF_8));
            startActivityForResult(llamada, elegirDonde, "alElegir");
        } catch (IOException | ActivityNotFoundException error) {
            descartar();
            llamada.reject("No se pudo guardar", error);
        }
    }

    /** `llamada` es null si Android cerró la app mientras se elegía: la página que esperaba ya no está. */
    @ActivityCallback
    private void alElegir(PluginCall llamada, ActivityResult resultado) {
        Intent datos = resultado.getData();
        Uri destino = resultado.getResultCode() == Activity.RESULT_OK && datos != null ? datos.getData() : null;
        // Fuera del hilo de la pantalla: el destino puede ser una nube.
        getBridge().execute(() -> {
            try {
                if (destino != null) {
                    copiar(destino);
                }
                if (llamada != null) {
                    llamada.resolve();
                }
            } catch (IOException | RuntimeException error) {
                // RuntimeException: es lo que lanzan las apps de archivos que fallan por dentro.
                Logger.error("No se pudo guardar el CSV", error);
                avisarDelFallo(llamada, error);
            } finally {
                descartar();
            }
        });
    }

    private void copiar(Uri destino) throws IOException {
        if (!ContentResolver.SCHEME_CONTENT.equals(destino.getScheme())) {
            // Una app de archivos maliciosa podría señalar así uno privado de Carrousel.
            throw new IOException("El destino no es un documento");
        }
        // Antes de abrir el destino, que lo vacía: Android pudo borrar la caché.
        byte[] contenido = Files.readAllBytes(pendiente().toPath());
        ContentResolver archivos = getContext().getContentResolver();
        try (OutputStream salida = archivos.openOutputStream(destino, "wt")) {
            if (salida == null) {
                throw new FileNotFoundException(destino.toString());
            }
            salida.write(contenido);
        } catch (IOException | RuntimeException error) {
            borrarIncompleto(archivos, destino);
            throw error;
        }
    }

    /** Un reporte a medias parecería bueno al abrirlo. */
    private void borrarIncompleto(ContentResolver archivos, Uri destino) {
        try {
            DocumentsContract.deleteDocument(archivos, destino);
        } catch (IOException | RuntimeException error) {
            Logger.error("No se pudo borrar el CSV incompleto", error);
        }
    }

    /** Lo dice la web o, si Android la cerró mientras se elegía, el propio teléfono. */
    private void avisarDelFallo(PluginCall llamada, Exception error) {
        if (llamada != null) {
            llamada.reject("No se pudo guardar", error);
            return;
        }
        getBridge().executeOnMainThread(() -> Toast.makeText(getContext(), R.string.archivo_no_guardado, Toast.LENGTH_LONG).show());
    }

    private void descartar() {
        if (!pendiente().delete()) {
            Logger.debug("No había ningún CSV pendiente");
        }
    }

    /** Capacitor guardaría aquí el CSV entero, y uno grande cierra la app al pasar a segundo plano. */
    @Override
    protected Bundle saveInstanceState() {
        return null;
    }
}
