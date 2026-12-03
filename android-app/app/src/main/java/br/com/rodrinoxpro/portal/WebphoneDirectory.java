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
                List<Extension> entries = parse(json.toString("UTF-8"));
                if (entries.stream().anyMatch(item -> item.photoPath.isEmpty())) {
                    try {
                        JSONObject contacts = (JSONObject) PortalRequest.json("chat-interno/pessoas", cookie, null);
                        fillMissingPhotos(entries, contacts.optJSONArray("pessoas"));
                    } catch (IOException | JSONException ignored) {
                        // Directory selection remains available when the contacts service is offline.
                    }
                }
                return entries;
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
            item.photoPath = profilePath(entry.optString("foto_url"));
            result.add(item);
        }
        return result;
    }

    static String profilePath(String raw) {
        try {
            URI uri = URI.create(PortalRequest.ORIGIN + "/").resolve(raw.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme()) ||
                !"rodrinoxpro.com.br".equalsIgnoreCase(uri.getRawAuthority()) || uri.getRawFragment() != null) return "";
            String path = uri.getRawPath();
            if (path == null || !path.matches("/colaborador/api/perfil/foto/[0-9]+/arquivo/[A-Za-z0-9_.-]+")) return "";
            return path + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery());
        } catch (IllegalArgumentException error) { return ""; }
    }

    static void fillMissingPhotos(List<Extension> entries, JSONArray people) {
        if (people == null) return;
        java.util.Map<String,String> photos = new java.util.HashMap<>();
        for (int i = 0; i < people.length(); i++) {
            JSONObject person = people.optJSONObject(i);
            if (person == null) continue;
            String name = person.optString("nome").trim().toLowerCase(java.util.Locale.ROOT);
            String path = profilePath(person.optString("foto_url"));
            if (!path.startsWith("/colaborador/api/perfil/foto/" + person.optLong("id") + "/")) path = "";
            photos.put(name, photos.containsKey(name) ? "" : path);
        }
        for (Extension entry : entries) {
            if (entry.photoPath.isEmpty() && !entry.name.isEmpty()) {
                String path = photos.get(entry.name.toLowerCase(java.util.Locale.ROOT));
                if (path != null) entry.photoPath = path;
            }
        }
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
