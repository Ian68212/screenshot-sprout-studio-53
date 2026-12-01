package br.com.rodrinoxpro.portal;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

final class PortalRequest {
    static final String ORIGIN = "https://rodrinoxpro.com.br";
    static final String API = ORIGIN + "/colaborador/api/";

    private PortalRequest() {}

    static Object json(String path, String cookie, JSONObject body) throws IOException, JSONException {
        if (cookie == null || cookie.isEmpty()) throw new IOException("Sessão do portal indisponível");
        HttpURLConnection connection = (HttpURLConnection) URI.create(API + path).toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(7000);
        connection.setReadTimeout(9000);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cookie", cookie);
        connection.setRequestProperty("Accept", "application/json");
        try {
            if (body != null) {
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setRequestProperty("X-Portal", "1");
                connection.setRequestProperty("Origin", ORIGIN);
                try (java.io.OutputStream output = connection.getOutputStream()) {
                    output.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            if (status != HttpURLConnection.HTTP_OK) throw new IOException("Portal respondeu " + status);
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                int size;
                while ((size = input.read(buffer)) != -1) {
                    if (output.size() + size > 1_048_576) throw new IOException("Resposta do portal excedeu o limite");
                    output.write(buffer, 0, size);
                }
                return new JSONTokener(output.toString("UTF-8")).nextValue();
            }
        } finally {
            connection.disconnect();
        }
    }
}
