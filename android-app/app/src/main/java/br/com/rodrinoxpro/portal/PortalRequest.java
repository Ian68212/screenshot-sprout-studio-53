package br.com.rodrinoxpro.portal;

import java.io.ByteArrayOutputStream;
import android.webkit.CookieManager;
import java.util.Objects;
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
        String[] renewed = "eu".equals(path) && body == null ? new String[1] : null;
        Object result = request(path, cookie, body, renewed);
        if (renewed != null && renewed[0] != null) {
            CookieManager manager = CookieManager.getInstance();
            if (Objects.equals(cookie, manager.getCookie(API))) {
                manager.setCookie(ORIGIN + "/colaborador/", renewed[0]);
                manager.flush();
            }
        }
        return result;
    }

    static Object deviceSession(String action, JSONObject body, String[] sessionCookie) throws IOException, JSONException {
        return request("sessao-app/" + action, null, body, sessionCookie);
    }

    static final class StatusException extends IOException {
        final int status;
        StatusException(int status) { super("Portal respondeu " + status); this.status = status; }
    }

    private static Object request(String path, String cookie, JSONObject body, String[] sessionCookie)
        throws IOException, JSONException {
        HttpURLConnection connection = (HttpURLConnection) URI.create(API + path).toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(7000);
        connection.setReadTimeout(9000);
        connection.setUseCaches(false);
        if (cookie != null) connection.setRequestProperty("Cookie", cookie);
        if (path.startsWith("sessao-app/")) connection.setRequestProperty("User-Agent", PortalDeviceSession.USER_AGENT);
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
            if (status != HttpURLConnection.HTTP_OK) throw new StatusException(status);
            if (sessionCookie != null) {
                for (var field : connection.getHeaderFields().entrySet()) {
                    if (!"Set-Cookie".equalsIgnoreCase(field.getKey())) continue;
                    for (String value : field.getValue()) {
                        if (value.startsWith("rp_sessao=")) sessionCookie[0] = value;
                    }
                }
            }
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
