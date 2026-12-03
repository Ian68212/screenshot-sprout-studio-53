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
        return parse(new JSONObject(data));
    }

    static List<Extension> parse(JSONObject portal) {
        String ownExtension = portal.optString("ramal");
        JSONArray entries = portal.optJSONArray("ramais");
        List<Extension> result = new ArrayList<>();
        if (entries == null) return result;
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (entry == null) continue;
            String number = entry.optString("numero");
            if (!number.matches("[0-9]{1,16}") || number.equals(ownExtension)) continue;
            String name = entry.isNull("nome") ? "" : entry.optString("nome").trim();
            String title = entry.isNull("cargo") ? "" : entry.optString("cargo").trim();
            String sipIdentifier = entry.isNull("identificadorSip") ? "" : entry.optString("identificadorSip").trim();
            Extension item = new Extension(number, name, title, sipIdentifier);
            String photo = entry.optString("foto_url", "");
            if (photo.startsWith("/colaborador/api/perfil/foto/")) {
                android.net.Uri uri = android.net.Uri.parse(photo);
                String decoded = uri.getPath();
                if (decoded != null && !decoded.contains("..") && !decoded.contains("\\") && uri.getFragment() == null)
                    item.photoPath = photo;
            }
            result.add(item);
        }
        return result;
    }

    static Extension findCaller(List<Extension> entries, String caller, String extension) {
        for (Extension entry : entries) {
            if (!entry.sipIdentifier.isEmpty() && entry.sipIdentifier.equalsIgnoreCase(caller)) return entry;
        }
        for (Extension entry : entries) {
            if (entry.number.equals(extension)) return entry;
        }
        return null;
    }

    static final class Extension {
        String photoPath = "";
        final String number;
        final String name;
        final String title;
        private final String sipIdentifier;

        Extension(String number, String name, String title, String sipIdentifier) {
            this.number = number;
            this.name = name;
            this.title = title;
            this.sipIdentifier = sipIdentifier;
        }

        String label() {
            String extension = "Ramal " + number;
            if (name.isEmpty()) return extension;
            return name + "\n" + extension + (title.isEmpty() ? "" : " · " + title);
        }
    }
}
