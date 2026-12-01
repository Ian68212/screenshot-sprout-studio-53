package br.com.rodrinoxpro.portal;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class WebphoneDirectory {
    static final String ENDPOINT = "https://rodrinoxpro.com.br/colaborador/api/telefonia/meu-ramal";
    private static final int MAX_RESPONSE_BYTES = 1_048_576;

    static List<Extension> load(String cookie) throws IOException, JSONException {
        if (cookie == null || cookie.isEmpty()) throw new IOException("Portal session is unavailable");
        HttpURLConnection connection = (HttpURLConnection) URI.create(ENDPOINT).toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(7000);
        connection.setReadTimeout(7000);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cookie", cookie);
        connection.setRequestProperty("Accept", "application/json");
        try {
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                throw new IOException("Portal directory is unavailable");
            }
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream json = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (json.size() + count > MAX_RESPONSE_BYTES) throw new IOException("Portal directory is too large");
                    json.write(buffer, 0, count);
                }
                return parse(json.toString("UTF-8"));
            }
        } finally {
            connection.disconnect();
        }
    }

    static List<Extension> parse(String data) throws JSONException {
        JSONObject portal = new JSONObject(data);
        String ownExtension = portal.optString("ramal");
        JSONArray entries = portal.getJSONArray("ramais");
        List<Extension> result = new ArrayList<>();
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (entry == null) continue;
            String number = entry.optString("numero");
            if (!number.matches("[0-9]{1,16}") || number.equals(ownExtension)) continue;
            String name = entry.isNull("nome") ? "" : entry.optString("nome").trim();
            String title = entry.isNull("cargo") ? "" : entry.optString("cargo").trim();
            result.add(new Extension(number, name, title));
        }
        return result;
    }

    static final class Extension {
        final String number;
        final String name;
        final String title;

        Extension(String number, String name, String title) {
            this.number = number;
            this.name = name;
            this.title = title;
        }

        String label() {
            String extension = "Ramal " + number;
            if (name.isEmpty()) return extension;
            return name + "\n" + extension + (title.isEmpty() ? "" : " · " + title);
        }
    }
}
