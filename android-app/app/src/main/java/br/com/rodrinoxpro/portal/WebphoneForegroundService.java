package br.com.rodrinoxpro.portal;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

public final class WebphoneForegroundService extends Service {
    static final String READ_PHONE_STATE =
        "location.origin === 'https://suite.uservoz.com.br' "
        + "&& location.pathname === '/suite/softphone_web.php' "
        + "&& window.rpAndroidDialerState ? window.rpAndroidDialerState() : null";
    private static final String SESSION_USER = "usuario";
    private static final int NOTIFICATION_ID = 4104;
    private static final long CHAT_INTERVAL_MS = 12000L;
    private static final long SESSION_INTERVAL_MS = 90000L;
    private static volatile WebphoneForegroundService active;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final Runnable pollPortal = this::pollPortal;
    private final Runnable pollPhone = this::pollPhone;
    private volatile long owner;
    private String verifiedCookie;
    private long verifyAgainAt;
    private boolean lineOnline;
    private WebView retainedPhone;
    private List<WebphoneDirectory.Extension> callerDirectory = Collections.emptyList();

    static Intent forUser(Context context, long owner) {
        return new Intent(context, WebphoneForegroundService.class).putExtra(SESSION_USER, owner);
    }

    static boolean runningFor(long owner) {
        WebphoneForegroundService service = active;
        return service != null && owner > 0 && service.owner == owner;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        long requestedOwner = intent == null ? 0 : intent.getLongExtra(SESSION_USER, 0);
        if (requestedOwner <= 0) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (runningFor(requestedOwner)) return START_NOT_STICKY;
        dropPhone();
        active = this;
        owner = requestedOwner;
        verifiedCookie = null;
        verifyAgainAt = 0;
        lineOnline = false;
        Notification status = PortalNotifications.activeLine(this, false);
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, status, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else startForeground(NOTIFICATION_ID, status);
        handler.removeCallbacks(pollPortal);
        handler.post(pollPortal);
        return START_NOT_STICKY;
    }

    static boolean canRetain(long owner, WebView phone) {
        return runningFor(owner) && phone.getContext() instanceof MutableContextWrapper
            && MainActivity.isWebphone(MainActivity.pageUri(phone));
    }

    static void retain(WebView phone, List<WebphoneDirectory.Extension> directory, String panel) {
        WebphoneForegroundService service = active;
        service.dropPhone();
        service.retainedPhone = phone;
        service.callerDirectory = directory;
        ((MutableContextWrapper) phone.getContext()).setBaseContext(service.getApplicationContext());
        phone.setWebChromeClient(new WebChromeClient());
        phone.setDownloadListener(null);
        phone.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame() && !MainActivity.isWebphone(request.getUrl());
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (view == service.retainedPhone && MainActivity.isWebphone(MainActivity.pageUri(view))) {
                    view.evaluateJavascript(panel, null);
                }
            }

            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (view == service.retainedPhone) service.dropPhone();
                return true;
            }
        });
        phone.evaluateJavascript(panel, null);
        service.handler.post(service.pollPhone);
    }

    static boolean hasRetainedPhone(long owner) {
        return runningFor(owner) && active.retainedPhone != null && currentCookie().equals(active.verifiedCookie);
    }

    static WebView takePhone(long owner) {
        if (!runningFor(owner)) return null;
        WebphoneForegroundService service = active;
        WebView phone = service.retainedPhone;
        service.retainedPhone = null;
        service.callerDirectory = Collections.emptyList();
        service.handler.removeCallbacks(service.pollPhone);
        return phone;
    }

    static void declineRetainedCall() {
        if (active != null) MainActivity.evaluateInDialer(active.retainedPhone, "window.rpAndroidDecline?.();");
    }

    static void updateLine(boolean online) {
        if (active == null || active.lineOnline == online) return;
        active.lineOnline = online;
        active.getSystemService(NotificationManager.class).notify(NOTIFICATION_ID,
            PortalNotifications.activeLine(active, online));
    }

    static void applyIncomingCall(Context context, WebView phone, JSONObject state, List<WebphoneDirectory.Extension> directory) {
        boolean ringing = state.optBoolean("ringing");
        long callId = state.optLong("incomingCallId");
        if (!ringing) PortalNotifications.endCall(context);
        if (!ringing && callId == 0) return;

        String caller = state.optString("caller");
        WebphoneDirectory.Extension collaborator = WebphoneDirectory.findCaller(
            directory, caller, state.optString("callerExtension"));
        if (ringing) PortalNotifications.incoming(context, caller, collaborator);
        if (callId == 0) return;

        String label = collaborator == null ? ""
            : collaborator.name.isEmpty() ? "Ramal " + collaborator.number : collaborator.name;
        if (!label.equals(state.optString("incomingCallerLabel"))) {
            MainActivity.evaluateInDialer(phone,
                "window.rpAndroidIdentifyCaller?.(" + callId + ", " + JSONObject.quote(label) + ");");
        }
    }

    private static final java.util.WeakHashMap<WebView, Recovery> recoveries = new java.util.WeakHashMap<>();
    private static final class Recovery {
        long checkAt;
        long retryAt;
        long delay = 20000;
        int misses;
        boolean pending;
    }

    static void transferRecovery(WebView previous, WebView replacement) {
        Recovery recovery = recoveries.remove(previous);
        if (recovery != null && replacement != null) recoveries.put(replacement, recovery);
    }

    static void checkRecovery(WebView view, JSONObject status, ExecutorService executor,
                              java.util.concurrent.Callable<Boolean> stillOwned, Runnable reopen) {
        long now = SystemClock.elapsedRealtime();
        Recovery recovery = recoveries.get(view);
        if (recovery == null) {
            recovery = new Recovery();
            recoveries.put(view, recovery);
        }
        final Recovery line = recovery;
        if (!status.optBoolean("needsRecovery")) {
            line.misses = 0;
            if (status.optBoolean("registered")) line.delay = 20000;
            return;
        }
        if (line.pending || now < line.checkAt || now < line.retryAt) return;
        line.checkAt = now + 10000;
        if (++line.misses < 2) return;
        String cookie = currentCookie();
        if (cookie.isEmpty()) return;
        line.pending = true;
        line.retryAt = now + line.delay;
        line.delay = Math.min(120000, line.delay * 2);
        Handler ui = new Handler(Looper.getMainLooper());
        executor.execute(() -> {
            boolean available = false;
            try {
                JSONObject settings = (JSONObject) PortalRequest.json("telefonia/meu-ramal", cookie, null);
                available = settings.optBoolean("webphoneDisponivel");
            } catch (Exception ignored) {}
            final boolean eligible = available;
            ui.post(() -> {
                try {
                    if (eligible && stillOwned.call() && cookie.equals(currentCookie())) {
                        view.evaluateJavascript("window.rpAndroidRecoveryNeeded?.() === true", value -> {
                            line.pending = false;
                            try {
                                if ("true".equals(value) && stillOwned.call() && cookie.equals(currentCookie())) reopen.run();
                            } catch (Exception ignored) {}
                        });
                        return;
                    }
                } catch (Exception ignored) {}
                line.pending = false;
            });
        });
    }

    private void pollPhone() {
        WebView phone = retainedPhone;
        if (phone == null) return;
        if ((PortalRequest.ORIGIN + MainActivity.PORTAL_DIALER_PATH).equals(phone.getUrl())) {
            handler.postDelayed(pollPhone, 900L);
            return;
        }
        if (!MainActivity.isWebphone(MainActivity.pageUri(phone))) {
            dropPhone();
            return;
        }
        if (!currentCookie().equals(verifiedCookie)) {
            handler.postDelayed(pollPhone, 900L);
            return;
        }
        phone.evaluateJavascript(READ_PHONE_STATE, state -> {
            if (phone != retainedPhone) return;
            handler.postDelayed(pollPhone, 900L);
            if (state == null || !state.startsWith("{") || !currentCookie().equals(verifiedCookie)) return;
            try {
                JSONObject status = new JSONObject(state);
                checkRecovery(phone, status, network,
                    () -> phone == retainedPhone && currentCookie().equals(verifiedCookie),
                    () -> phone.loadUrl(PortalRequest.ORIGIN + MainActivity.PORTAL_DIALER_PATH));
                updateLine(status.optBoolean("online"));
                applyIncomingCall(this, phone, status, callerDirectory);
            } catch (JSONException ignored) {}
        });
    }

    private void pollPortal() {
        String cookie = currentCookie();
        if (cookie.isEmpty()) {
            endAuthorizedSession();
            return;
        }
        long expectedOwner = owner;
        boolean verify = !cookie.equals(verifiedCookie) || SystemClock.elapsedRealtime() >= verifyAgainAt;
        boolean checkLine = verify && retainedPhone != null;
        network.execute(() -> {
            boolean authenticated = !verify;
            boolean revoked = false;
            Integer unread = null;
            JSONObject phoneSettings = null;
            try {
                if (verify) {
                    authenticated = ((JSONObject) PortalRequest.json("eu", cookie, null)).getLong("id") == expectedOwner;
                    revoked = !authenticated;
                }
                if (authenticated) {
                    unread = ((JSONObject) PortalRequest.json("chat-interno/nao-lidas", cookie, null)).getInt("total");
                    if (checkLine) phoneSettings = (JSONObject) PortalRequest.json("telefonia/meu-ramal", cookie, null);
                }
            } catch (IOException error) {
                revoked = "Portal respondeu 401".equals(error.getMessage());
            } catch (JSONException | ClassCastException ignored) {}

            boolean validSession = authenticated;
            boolean invalidSession = revoked;
            Integer unreadCount = unread;
            JSONObject line = phoneSettings;
            handler.post(() -> {
                if (active != this || owner != expectedOwner) return;
                if (!cookie.equals(currentCookie())) {
                    handler.post(pollPortal);
                    return;
                }
                if (invalidSession) {
                    endAuthorizedSession();
                    return;
                }
                if (validSession && verify) {
                    verifiedCookie = cookie;
                    verifyAgainAt = SystemClock.elapsedRealtime() + SESSION_INTERVAL_MS;
                }
                if (line != null && retainedPhone != null) {
                    if (line.optBoolean("webphoneDisponivel")) callerDirectory = WebphoneDirectory.parse(line);
                    else dropPhone();
                }
                if (unreadCount != null) InboxNotificationsWorker.updateChatCount(this, expectedOwner, unreadCount);
                handler.postDelayed(pollPortal, unreadCount == null ? 30000L : CHAT_INTERVAL_MS);
            });
        });
    }

    private static String currentCookie() {
        String cookie = CookieManager.getInstance().getCookie(PortalRequest.API);
        return cookie == null ? "" : cookie;
    }

    private void endAuthorizedSession() {
        InboxNotificationsWorker.signOut(this);
        stopSelf();
    }

    private void dropPhone() {
        handler.removeCallbacks(pollPhone);
        if (retainedPhone == null) return;
        WebView phone = retainedPhone;
        retainedPhone = null;
        callerDirectory = Collections.emptyList();
        PortalNotifications.endCall(this);
        phone.destroy();
        updateLine(false);
    }

    @Override public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        network.shutdownNow();
        if (active == this) active = null;
        dropPhone();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
