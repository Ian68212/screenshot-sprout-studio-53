package br.com.rodrinoxpro.portal;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public final class InboxNotificationsWorker extends Worker {
    private static final String PERIODIC = "avisos-portal";
    private static final String IMMEDIATE = "avisos-portal-atualizar";
    private static final String PREFS = "avisos-portal";
    private static final Constraints NETWORK = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();

    public InboxNotificationsWorker(Context context, WorkerParameters params) {
        super(context, params);
    }

    static void schedule(Context context) {
        PeriodicWorkRequest check = new PeriodicWorkRequest.Builder(InboxNotificationsWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(NETWORK).build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, check);
    }

    static void refresh(Context context) {
        OneTimeWorkRequest check = new OneTimeWorkRequest.Builder(InboxNotificationsWorker.class).setConstraints(NETWORK).build();
        WorkManager.getInstance(context).enqueueUniqueWork(IMMEDIATE, ExistingWorkPolicy.KEEP, check);
    }

    static void signOut(Context context) {
        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC);
        WorkManager.getInstance(context).cancelUniqueWork(IMMEDIATE);
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
        FirebaseMessaging.getInstance().deleteToken();
    }

    static void markPush(Context context, String section) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putLong(section + "-push", System.currentTimeMillis()).apply();
    }

    @Override public Result doWork() {
        Context context = getApplicationContext();
        String cookie = CookieManager.getInstance().getCookie(PortalRequest.API);
        long owner;
        try {
            owner = ((JSONObject) PortalRequest.json("eu", cookie, null)).getLong("id");
        } catch (Exception e) {
            return Result.success();
        }
        if (!sessionCurrent(cookie)) return Result.success();
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prepareUser(prefs, owner);
        registerDevice(prefs, cookie, owner);
        if (!WebphoneForegroundService.runningFor(owner)) {
            try {
                int unread = ((JSONObject) PortalRequest.json("chat-interno/nao-lidas", cookie, null)).getInt("total");
                if (sessionCurrent(cookie) && !WebphoneForegroundService.runningFor(owner)) {
                    updateChatCount(context, owner, unread);
                }
            } catch (Exception ignored) {
                // A próxima verificação tenta novamente.
            }
        }
        checkCount(context, prefs, cookie, PortalNotifications.MAIL, "email-corporativo/notificacoes", "naoLidas",
            "E-mail corporativo", "Você recebeu um novo e-mail.");
        checkAttendance(context, prefs, cookie);
        return Result.success();
    }

    private static synchronized void prepareUser(SharedPreferences prefs, long owner) {
        if (prefs.getLong("usuario", -1L) != owner) prefs.edit().clear().putLong("usuario", owner).apply();
    }

    static synchronized void updateChatCount(Context context, long owner, int current) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prepareUser(prefs, owner);
        String section = PortalNotifications.CHAT;
        int previous = prefs.getInt(section + "-total", -1);
        prefs.edit().putInt(section + "-total", current).apply();
        long elapsedSincePush = System.currentTimeMillis() - prefs.getLong(section + "-push", 0L);
        if (previous >= 0 && current > previous && elapsedSincePush >= 25000L) {
            PortalNotifications.message(context, section, "Chat Interno", "Você recebeu uma nova mensagem.");
        }
    }

    private void registerDevice(SharedPreferences prefs, String cookie, long owner) {
        try {
            String token = Tasks.await(FirebaseMessaging.getInstance().getToken(), 8, TimeUnit.SECONDS);
            if (prefs.getLong("dispositivo-usuario", -1L) == owner && token.hashCode() == prefs.getInt("dispositivo", 0)) return;
            if (!sessionCurrent(cookie)) return;
            PortalRequest.json("push/registrar", cookie, new JSONObject().put("token", token));
            if (!sessionCurrent(cookie)) return;
            prefs.edit().putLong("dispositivo-usuario", owner).putInt("dispositivo", token.hashCode()).apply();
        } catch (Exception ignored) {
            // A próxima verificação tenta novamente quando a rede e o Firebase responderem.
        }
    }

    private void checkCount(Context context, SharedPreferences prefs, String cookie, String section, String path,
                            String field, String title, String text) {
        if (!sessionCurrent(cookie)) return;
        try {
            int current = ((JSONObject) PortalRequest.json(path, cookie, null)).getInt(field);
            if (!sessionCurrent(cookie)) return;
            int previous = prefs.getInt(section + "-total", -1);
            prefs.edit().putInt(section + "-total", current).apply();
            if (previous >= 0 && current > previous && !recentPush(prefs, section)) {
                PortalNotifications.message(context, section, title, text);
            }
        } catch (Exception ignored) {
            // Uma falha de rede ou permissão não substitui a contagem anterior.
        }
    }

    private void checkAttendance(Context context, SharedPreferences prefs, String cookie) {
        if (!sessionCurrent(cookie)) return;
        try {
            Object response = PortalRequest.json("atendimento/consultar/tickets", cookie, null);
            JSONArray tickets = response instanceof JSONArray ? (JSONArray) response : rows((JSONObject) response);
            if (tickets == null) return;
            Set<String> markers = new HashSet<>();
            for (int i = 0; i < tickets.length(); i++) {
                JSONObject ticket = tickets.optJSONObject(i);
                if (ticket == null) continue;
                String scope = ticket.optString("rodrinoxFila");
                if (!"fila".equals(scope) && !"meus".equals(scope)) continue;
                String id = ticket.optString("id");
                if (id.isEmpty()) continue;
                JSONObject last = ticket.optJSONObject("lastMessage");
                if (last == null && ticket.optJSONObject("contact") != null) last = ticket.optJSONObject("contact").optJSONObject("lastMessage");
                String change = "";
                if (last != null && !last.optBoolean("isFromMe") && !last.optBoolean("fromMe")
                    && !"user".equals(last.optString("origin")) && !"outbound".equals(last.optString("direction"))) {
                    change = last.optString("id", last.optString("createdAt"));
                }
                markers.add(Integer.toHexString((id + ":" + change).hashCode()));
            }
            if (!sessionCurrent(cookie)) return;
            Set<String> previous = prefs.getStringSet("atendimento-eventos", null);
            prefs.edit().putStringSet("atendimento-eventos", markers).apply();
            if (previous != null && !previous.containsAll(markers) && !recentPush(prefs, PortalNotifications.ATTENDANCE)) {
                PortalNotifications.message(context, PortalNotifications.ATTENDANCE, "Central de Atendimento",
                    "Há uma novidade nos atendimentos da Rodrinoxpro.");
            }
        } catch (Exception ignored) {
            // A consulta usa as permissões já verificadas pelo portal.
        }
    }

    private boolean sessionCurrent(String cookie) {
        return !isStopped() && cookie != null && cookie.equals(CookieManager.getInstance().getCookie(PortalRequest.API));
    }

    private static JSONArray rows(JSONObject payload) {
        for (String key : new String[]{"rows", "data", "items", "results"}) {
            JSONArray array = payload.optJSONArray(key);
            if (array != null) return array;
        }
        return null;
    }

    private static boolean recentPush(SharedPreferences prefs, String section) {
        long timestamp = prefs.getLong(section + "-push", 0L);
        return timestamp > 0 && System.currentTimeMillis() - timestamp < TimeUnit.MINUTES.toMillis(16);
    }
}
