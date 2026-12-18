package br.com.rodrinoxpro.portal;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Context;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.PermissionRequest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.MutableContextWrapper;
import java.lang.ref.WeakReference;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.ContactsContract;
import android.telephony.PhoneNumberUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.ConsoleMessage;
import android.webkit.JsResult;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String PORTAL_URL = "https://rodrinoxpro.com.br/colaborador/";
    static final String PORTAL_DIALER_PATH = "/colaborador/api/telefonia/discador";
    private static final String WEBPHONE_HOST = "suite.uservoz.com.br";
    private static final String WEBPHONE_PATH = "/suite/softphone_web.php";
    private static final String WEBPHONE_SCRIPT_PATH = "/suite/js/softphone/softphone_web.js";
    private static final int FILE_CHOOSER_REQUEST = 7102;
    private static final int MICROPHONE_PERMISSION_REQUEST = 7103;
    private static final int CONTACT_PHONE_REQUEST = 7104;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 7105;
    private static WeakReference<MainActivity> currentActivity = new WeakReference<>(null);
    private static final String PORTAL_DIALER_ENTRY =
        "(() => {"
        + "if (location.origin !== 'https://rodrinoxpro.com.br' || window.rpAndroidDialerEntry) return;"
        + "window.rpAndroidDialerEntry = true;"
        + "document.addEventListener('click', (event) => {"
        + "if (!event.target.closest?.('#sidebarAttendance .telefonia-atalho')) return;"
        + "event.preventDefault(); event.stopImmediatePropagation();"
        + "location.assign('" + PORTAL_DIALER_PATH + "');"
        + "}, true);"
        + "})();";
    private PermissionRequest pendingMicrophoneRequest;
    private static final long LOAD_TIMEOUT_MS = 25000L;

    private FrameLayout root;
    private WebView webView;
    private WebView portalView;
    private WebView phoneView;
    private boolean appVisible;
    private boolean sessionCheck;
    private boolean restoreDialerOnResume;
    private int phoneAudioRoute;
    private boolean ringingOnLockScreen;
    private long portalUser;
    private List<WebphoneDirectory.Extension> callerDirectory = Collections.emptyList();
    private String pendingSection;
    private String pendingAnswer;
    private final Runnable verifySession = this::verifyPortalSession;
    private View messageView;
    private ProgressBar progress;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean openingWebphone;
    private String webphonePanel;
    private String portalMenu;
    private String portalHome;
    private String portalAppearance;
    private String devicePublicKey;
    private WebphoneAudioRoute webphoneAudio;
    private final ExecutorService directoryExecutor = Executors.newSingleThreadExecutor();
    private boolean directoryLoading;
    private Uri pendingContactPage;
    private final WebphoneDiagnostics webphoneDiagnostics = new WebphoneDiagnostics();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable refreshWebphoneAudio = this::refreshWebphoneAudio;
    private final Runnable showWebphoneFailure = () -> {
        String failure = webphoneDiagnostics.takeFailure();
        if (failure != null && !isFinishing() && !isDestroyed()) {
            new AlertDialog.Builder(this)
                .setTitle("Diagnóstico da chamada")
                .setMessage(failure)
                .setPositiveButton("Fechar", null)
                .show();
        }
    };
    private final Runnable loadTimeout = () -> showMessage(
        "O portal demorou para responder. Verifique sua conexão e tente novamente.",
        "Tentar novamente"
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        root = new FrameLayout(this);
        setContentView(root);
        webphoneAudio = new WebphoneAudioRoute(this);
        hideSystemBars();
        currentActivity = new WeakReference<>(this);
        PortalNotifications.channels(this);
        createAndLoadWebView();
        receiveNotificationIntent(getIntent());
        if (Build.VERSION.SDK_INT >= 33 && !getPreferences(MODE_PRIVATE).getBoolean("avisos-solicitados", false)
            && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("avisos-solicitados", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
        }
    }

    private void createAndLoadWebView() {
        try {
            openingWebphone = false;
            resetWebphoneDiagnostics();
            stopWebphoneAudio();
            if (portalMenu == null) portalMenu = readAsset("portal-menu.js");
            if (portalAppearance == null) {
                portalAppearance = "(function(appearanceCss){" + readAsset("portal-appearance.js") + "\n})("
                    + JSONObject.quote(readAsset("portal-appearance.css")) + ");";
            }
            if (portalHome == null) {
                portalHome = "(function(homeCss){" + readAsset("portal-home.js") + "\n})("
                    + JSONObject.quote(readAsset("portal-home.css")) + ");";
            }
            if (webphonePanel == null) {
                webphonePanel = "(function(panelCss){" + readAsset("webphone-panel.js") + "\n})("
                    + JSONObject.quote(readAsset("webphone-panel.css")) + ");";
            }
            if (phoneView != null) closePhone();
            if (portalView != null) {
                root.removeView(portalView);
                portalView.destroy();
            }
            hideMessage();
            portalView = createWebView(false);
            webView = portalView;
            root.addView(portalView, fillWindow());
            handler.removeCallbacks(loadTimeout);
            handler.postDelayed(loadTimeout, LOAD_TIMEOUT_MS);
            WebView initialView = portalView;
            directoryExecutor.execute(() -> {
                String cookie = CookieManager.getInstance().getCookie(PortalRequest.API);
                if (cookie == null || cookie.isEmpty()) PortalDeviceSession.restore(cookie);
                String publicKey = PortalDeviceSession.publicKey();
                handler.post(() -> {
                    if (portalView != initialView || isFinishing() || isDestroyed()) return;
                    devicePublicKey = publicKey;
                    initialView.loadUrl(PORTAL_URL);
                });
            });
        } catch (Throwable error) {
            showMessage("Falha ao iniciar o aplicativo: " + error.getClass().getSimpleName(), "Tentar novamente");
        }
    }

    private FrameLayout.LayoutParams fillWindow() {
        return new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
    }

    private WebView createWebView(boolean telephone) {
        final WebView configured = new WebView(telephone ? new MutableContextWrapper(getApplicationContext()) : this);
        if (telephone) configured.setBackgroundColor(Color.rgb(17, 29, 48));
        WebSettings settings = configured.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " RodrinoxAndroid/1.0 " + PortalDeviceSession.USER_AGENT);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(configured, true);

        attachWebViewClients(configured);
        if (!telephone) {
            configured.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
                startPortalDownload(url, userAgent, contentDisposition, mimeType));
        }
        return configured;
    }

    private void startPortalDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        try {
            Uri uri = Uri.parse(url);
            if (!isHttpsHost(uri, "rodrinoxpro.com.br") && !isHttpsHost(uri, "www.rodrinoxpro.com.br")) {
                Toast.makeText(this, "Download bloqueado: endereço externo.", Toast.LENGTH_LONG).show();
                return;
            }
            String fileName = URLUtil.guessFileName(url, contentDisposition,
                mimeType == null || mimeType.isEmpty() ? "application/octet-stream" : mimeType);
            DownloadManager.Request request = new DownloadManager.Request(uri);
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
            if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
            request.addRequestHeader("X-Portal", "1");
            request.setTitle(fileName);
            request.setDescription("Baixando documento da Rodrinox Pro");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            if (mimeType != null && !mimeType.isEmpty()) request.setMimeType(mimeType);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
            } else {
                request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, fileName);
            }
            DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) throw new IllegalStateException("Gerenciador de downloads indisponível");
            manager.enqueue(request);
            Toast.makeText(this, "Download iniciado. Verifique a pasta Downloads.", Toast.LENGTH_LONG).show();
        } catch (Throwable error) {
            Toast.makeText(this, "Não foi possível baixar o arquivo. Tente novamente.", Toast.LENGTH_LONG).show();
        }
    }

    private void attachWebViewClients(final WebView configured) {
        if (configured.getContext() instanceof MutableContextWrapper) {
            ((MutableContextWrapper) configured.getContext()).setBaseContext(this);
        }
        configured.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                String host = uri.getHost() == null ? "" : uri.getHost();
                boolean internalHost = host.equals("rodrinoxpro.com.br")
                    || host.endsWith(".rodrinoxpro.com.br");
                if (request.isForMainFrame()) {
                    if (isHttpsHost(uri, "rodrinoxpro.com.br")
                        && PORTAL_DIALER_PATH.equals(uri.getPath())) {
                        // Keep the portal cookie on the authenticated request that redirects to UserVoz.
                        if (view == portalView) {
                            openPhone();
                            return true;
                        }
                        openingWebphone = view == phoneView;
                        return view != phoneView;
                    }
                    boolean allowWebphone = view == phoneView && isWebphone(uri)
                        && (openingWebphone || isWebphone(pageUri(view)));
                    if (view == phoneView) openingWebphone = false;
                    if (allowWebphone) return false;
                    if (isWebphone(uri)) return true;
                    if (view == phoneView) {
                        if (isHttpsHost(uri, "rodrinoxpro.com.br")) {
                            handler.post(() -> { if (view == phoneView) closePhone(); });
                        }
                        return true;
                    }
                } else if (isHttpsHost(uri, WEBPHONE_HOST)) {
                    return false;
                }
                if (scheme.equals("https") && internalHost) return false;
                if (scheme.equals("http") || scheme.equals("https")
                    || scheme.equals("mailto") || scheme.equals("tel")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException ignored) { }
                    return true;
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (view == phoneView) {
                    resetWebphoneDiagnostics();
                    stopWebphoneAudio();
                }
                view.getSettings().setMediaPlaybackRequiresUserGesture(!isWebphone(Uri.parse(url)));
                if (view == webView) {
                    handler.removeCallbacks(loadTimeout);
                    handler.postDelayed(loadTimeout, LOAD_TIMEOUT_MS);
                }
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                if (view == phoneView) openingWebphone = false;
                if (view == webView) {
                    handler.removeCallbacks(loadTimeout);
                    hideMessage();
                }
                Uri page = Uri.parse(url);
                if (view == phoneView && !isWebphone(page)) {
                    closePhone();
                    if (pendingSection != null && PortalNotifications.PHONE.equals(pendingSection)) pendingSection = null;
                } else prepareDialer(view, page);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                prepareDialer(view, Uri.parse(url));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && view == webView) {
                    handler.removeCallbacks(loadTimeout);
                    showMessage("Não foi possível carregar o portal. Confira a internet e tente novamente.", "Tentar novamente");
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, android.webkit.WebResourceResponse response) {
                if (view == webView && request.isForMainFrame() && response.getStatusCode() >= 500) {
                    handler.removeCallbacks(loadTimeout);
                    showMessage("O servidor do portal respondeu com erro (" + response.getStatusCode() + "). Tente novamente mais tarde.", "Tentar novamente");
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler sslHandler, SslError error) {
                sslHandler.cancel();
                if (view == phoneView && view != webView) { closePhone(); return; }
                handler.removeCallbacks(loadTimeout);
                showMessage("Não foi possível validar a conexão segura com o portal. Atualize o Android System WebView e tente novamente.", "Tentar novamente");
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                if (view == phoneView) {
                    closePhone();
                } else if (view == portalView) {
                    handler.removeCallbacks(loadTimeout);
                    root.removeView(view);
                    view.destroy();
                    portalView = null;
                    if (view == webView) webView = null;
                    showMessage("O componente de navegação do Android foi encerrado. Toque para reiniciar o aplicativo.", "Reiniciar");
                }
                return true;
            }
        });

        configured.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Uri source = message.sourceId() == null ? Uri.EMPTY : Uri.parse(message.sourceId());
                if (!isHttpsHost(source, WEBPHONE_HOST) || !WEBPHONE_SCRIPT_PATH.equals(source.getPath())) {
                    return super.onConsoleMessage(message);
                }
                if (configured != webView || !canGrantMicrophone(source)) return true;
                String text = message.message();
                if (text.startsWith("Falha na transferência (REFER):")) {
                    evaluateInDialer("window.rpAndroidTransferFailed?.();");
                } else if (text.endsWith("Inviter.invite")) {
                    handler.removeCallbacks(showWebphoneFailure);
                    webphoneDiagnostics.beginOutgoingCall();
                } else if (webphoneDiagnostics.observe(text)) {
                    handler.removeCallbacks(showWebphoneFailure);
                    handler.postDelayed(showWebphoneFailure, 450L);
                }
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (view != phoneView || !isWebphone(Uri.parse(url))) return super.onJsConfirm(view, url, message, result);
                if (view != webView || !appVisible || isFinishing()) {
                    result.cancel();
                    return true;
                }
                new AlertDialog.Builder(MainActivity.this)
                    .setTitle("Ligação telefônica").setMessage(message)
                    .setNegativeButton("Cancelar", (dialog, which) -> result.cancel())
                    .setPositiveButton("Confirmar", (dialog, which) -> result.confirm())
                    .setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    Uri origin = request.getOrigin();
                    if (configured != webView || !canGrantMicrophone(origin)) { request.deny(); return; }
                    boolean portalCamera = isHttpsHost(origin, "rodrinoxpro.com.br") || isHttpsHost(origin, "www.rodrinoxpro.com.br");
                    java.util.ArrayList<String> missing = new java.util.ArrayList<>();
                    for (String resource : request.getResources()) {
                        String permission;
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) permission = Manifest.permission.RECORD_AUDIO;
                        else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) && portalCamera) permission = Manifest.permission.CAMERA;
                        else { request.deny(); return; }
                        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED && !missing.contains(permission)) missing.add(permission);
                    }
                    if (request.getResources().length == 0) { request.deny(); return; }
                    if (pendingMicrophoneRequest != null) { pendingMicrophoneRequest.deny(); pendingMicrophoneRequest = null; }
                    if (missing.isEmpty()) request.grant(request.getResources());
                    else {
                        pendingMicrophoneRequest = request;
                        requestPermissions(missing.toArray(new String[0]), MICROPHONE_PERMISSION_REQUEST);
                    }
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (pendingMicrophoneRequest == request) pendingMicrophoneRequest = null;
                });
            }

            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (configured == webView && progress != null) {
                    progress.setProgress(newProgress);
                    progress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQUEST);
                    return true;
                } catch (Exception ex) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "Não foi possível abrir os arquivos.", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        configured.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (ActivityNotFoundException ignored) {
                Toast.makeText(this, "Não há aplicativo disponível para abrir este arquivo.", Toast.LENGTH_SHORT).show();
            }
        });
    }

    static Uri pageUri(WebView view) {
        String url = view == null ? null : view.getUrl();
        return url == null ? Uri.EMPTY : Uri.parse(url);
    }

    private String readAsset(String path) throws IOException {
        try (InputStream input = getAssets().open(path); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return output.toString("UTF-8");
        }
    }

    private void prepareDialer(WebView view, Uri page) {
        if (!page.equals(pageUri(view))) return;
        if (view == phoneView && isWebphone(page)) {
            view.evaluateJavascript(webphonePanel, null);
            handler.removeCallbacks(refreshWebphoneAudio);
            handler.post(refreshWebphoneAudio);
        } else if (view == portalView && isHttpsHost(page, "rodrinoxpro.com.br")
            && page.getPath() != null && page.getPath().startsWith("/colaborador/")) {
            if (devicePublicKey != null && isLoginPage(page)) {
                view.evaluateJavascript("if (location.origin === 'https://rodrinoxpro.com.br' "
                    + "&& /^\\/colaborador\\/(?:index\\.html)?$/.test(location.pathname)) "
                    + "window.rpAndroidDeviceKey = " + JSONObject.quote(devicePublicKey), null);
            }
            view.evaluateJavascript(PORTAL_DIALER_ENTRY, null);
            view.evaluateJavascript(portalMenu, null);
            view.evaluateJavascript(portalHome, null);
            view.evaluateJavascript(portalAppearance, null);
            handlePortalSection();
            verifyPortalSession();
        }
    }

    private static boolean isLoginPage(Uri page) {
        return "/colaborador/".equals(page.getPath()) || "/colaborador/index.html".equals(page.getPath());
    }

    private void verifyPortalSession() {
        handler.removeCallbacks(verifySession);
        if (isFinishing() || isDestroyed() || portalView == null || sessionCheck) return;
        String cookie = CookieManager.getInstance().getCookie(PortalRequest.API);
        sessionCheck = true;
        directoryExecutor.execute(() -> {
            long owner = -1;
            JSONObject phoneSettings = null;
            boolean restore = cookie == null || cookie.isEmpty();
            if (!restore) {
                try {
                    owner = ((JSONObject) PortalRequest.json("eu", cookie, null)).getLong("id");
                } catch (PortalRequest.StatusException error) {
                    restore = error.status == 401;
                } catch (Exception ignored) {}
            }
            if (restore) {
                PortalDeviceSession.RestoreResult restored = PortalDeviceSession.restore(cookie);
                if (restored == PortalDeviceSession.RestoreResult.RESTORED) {
                    handler.post(() -> {
                        sessionCheck = false;
                        if (isFinishing() || isDestroyed() || portalView == null) return;
                        if (isLoginPage(pageUri(portalView))) portalView.reload();
                        else verifyPortalSession();
                    });
                    return;
                }
                // Falha de rede, limite ou indisponibilidade não significam logout.
                owner = restored == PortalDeviceSession.RestoreResult.REJECTED ? 0 : -1;
            }
            if (owner > 0) {
                try {
                    phoneSettings = (JSONObject) PortalRequest.json("telefonia/meu-ramal", cookie, null);
                } catch (Exception ignored) {
                    // Uma falha do módulo de telefonia não invalida o login do portal.
                }
            }
            final long checkedUser = owner;
            final JSONObject checkedPhoneSettings = phoneSettings;
            handler.post(() -> {
                sessionCheck = false;
                if (isFinishing() || isDestroyed()) return;
                if (!java.util.Objects.equals(cookie, CookieManager.getInstance().getCookie(PortalRequest.API))) {
                    verifyPortalSession();
                    return;
                }
                if (checkedUser == 0) signOutNative();
                else if (checkedUser > 0) {
                    if (portalUser != checkedUser) {
                        if (portalUser != 0) closePhone();
                        callerDirectory = Collections.emptyList();
                        portalUser = checkedUser;
                        CookieManager.getInstance().flush();
                        InboxNotificationsWorker.schedule(this);
                        InboxNotificationsWorker.refresh(this);
                    }
                    if (checkedPhoneSettings != null) {
                        callerDirectory = WebphoneDirectory.parse(checkedPhoneSettings);
                        if (checkedPhoneSettings.optBoolean("webphoneDisponivel")) {
                            if (phoneView == null && appVisible) preparePhone();
                            if (PortalNotifications.PHONE.equals(pendingSection) || (appVisible && restoreDialerOnResume)) {
                                restoreDialerOnResume = false;
                                openPhone();
                            }
                        } else closePhone();
                    }
                    keepBackgroundNotifications();
                    handlePortalSection();
                }
                if (checkedUser != 0) handler.postDelayed(verifySession, checkedUser < 0 ? 30000L : 90000L);
            });
        });
    }

    private void signOutNative() {
        if (portalUser > 0) InboxNotificationsWorker.signOut(this);
        stopService(new Intent(this, WebphoneForegroundService.class));
        portalUser = 0;
        restoreDialerOnResume = false;
        callerDirectory = Collections.emptyList();
        pendingSection = null;
        closePhone();
    }

    private void preparePhone() {
        if (phoneView != null || portalView == null) return;
        phoneView = WebphoneForegroundService.takePhone(portalUser);
        boolean reused = phoneView != null;
        if (reused) attachWebViewClients(phoneView);
        else phoneView = createWebView(true);
        phoneView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        root.addView(phoneView, 0, fillWindow());
        if (reused) {
            phoneView.onResume();
            handler.post(refreshWebphoneAudio);
        } else {
            openingWebphone = true;
            phoneView.loadUrl(PortalRequest.ORIGIN + PORTAL_DIALER_PATH);
        }
    }

    private WebView reconnectingPhone;
    private WebView checkingPreviousPhone;
    private long reconnectAttempt;
    private final Runnable reconnectTimeout = () -> finishReconnect("Registro do ramal não confirmado. Tente novamente.");

    private void finishReconnect(String message) {
        handler.removeCallbacks(reconnectTimeout);
        checkingPreviousPhone = null;
        reconnectingPhone = null;
        if (message != null && !isDestroyed()) Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private void reconnectPhone(WebView previous) {
        if (previous == null || previous != phoneView || webView != previous || reconnectingPhone != null) return;
        long attempt = ++reconnectAttempt;
        long owner = portalUser;
        String cookie = CookieManager.getInstance().getCookie(PortalRequest.API);
        checkingPreviousPhone = previous;
        reconnectingPhone = previous;
        Toast.makeText(this, "Reconectando ramal…", Toast.LENGTH_SHORT).show();
        handler.postDelayed(reconnectTimeout, 25000);
        directoryExecutor.execute(() -> {
            boolean available;
            try {
                JSONObject settings = (JSONObject) PortalRequest.json("telefonia/meu-ramal", cookie, null);
                available = settings.optBoolean("webphoneDisponivel");
            } catch (Exception error) {
                available = false;
            }
            final boolean canOpen = available;
            handler.post(() -> {
                if (isDestroyed() || attempt != reconnectAttempt || reconnectingPhone != previous) return;
                if (!canOpen || owner != portalUser || previous != webView ||
                    !java.util.Objects.equals(cookie, CookieManager.getInstance().getCookie(PortalRequest.API))) {
                    finishReconnect("Não foi possível confirmar o ramal desta sessão.");
                    return;
                }
                closePhone();
                openPhone();
                reconnectingPhone = phoneView;
                handler.postDelayed(reconnectTimeout, 25000);
            });
        });
    }

    private void openPhone() {
        preparePhone();
        if (phoneView == null) return;
        hideMessage();
        webView = phoneView;
        phoneView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        phoneView.bringToFront();
        phoneView.requestFocus();
        restoreDialerOnResume = false;
        pendingSection = null;
    }

    private void confirmReconnect() {
        if (reconnectingPhone != null) return;
        WebView current = phoneView;
        new AlertDialog.Builder(this)
            .setMessage("Reconectar o ramal agora? Se houver uma ligação, ela será encerrada.")
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Reconectar", (dialog, which) -> reconnectPhone(current))
            .show();
    }

    private void showPortal() {
        if (portalView == null) return;
        clearCallScreen();
        hideMessage();
        if (phoneView != null) phoneView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        webView = portalView;
        portalView.bringToFront();
        portalView.requestFocus();
    }

    private void closePhone() {
        finishReconnect(null);
        stopWebphoneAudio();
        if (phoneView != null) {
            PortalNotifications.endCall(this);
            WebphoneForegroundService.updateLine(false);
        }
        clearCallScreen();
        openingWebphone = false;
        pendingAnswer = null;
        if (phoneView == null) return;
        WebView old = phoneView;
        phoneView = null;
        if (webView == old) showPortal();
        root.removeView(old);
        old.destroy();
    }

    private void keepBackgroundNotifications() {
        if (!appVisible || portalUser <= 0 || WebphoneForegroundService.runningFor(portalUser)
            || !PortalNotifications.permitted(this)) return;
        Intent service = WebphoneForegroundService.forUser(this, portalUser);
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(service);
            else startService(service);
        } catch (IllegalStateException | SecurityException ignored) {
            // Uma nova tentativa é feita quando o app voltar à tela.
        }
    }

    private boolean retainPhone() {
        if (phoneView == null || !WebphoneForegroundService.canRetain(portalUser, phoneView)) return false;
        stopWebphoneAudio();
        finishReconnect(null);
        WebView retained = phoneView;
        phoneView = null;
        if (webView == retained) {
            webView = portalView;
            restoreDialerOnResume = true;
        }
        root.removeView(retained);
        WebphoneForegroundService.retain(retained, callerDirectory, webphonePanel);
        return true;
    }

    private void refreshWebphoneAudio() {
        WebView current = phoneView;
        if (isDestroyed() || !isWebphone(pageUri(current))) return;
        current.evaluateJavascript(
            WebphoneForegroundService.READ_PHONE_STATE,
            state -> {
                if (current != phoneView || isDestroyed() || !isWebphone(pageUri(current))) return;
                updateDialerState(state);
                handler.removeCallbacks(refreshWebphoneAudio);
                handler.postDelayed(refreshWebphoneAudio, appVisible ? 275L : 900L);
            });
    }

    private void updateDialerState(String state) {
        if (state == null || !state.startsWith("{")) return;
        try {
            JSONObject status = new JSONObject(state);
            if (phoneView != null && reconnectingPhone == phoneView && status.optBoolean("registered")
                && reconnectingPhone != checkingPreviousPhone) finishReconnect("Ramal reconectado.");
            WebView observed = phoneView;
            if (observed != null && reconnectingPhone == null) {
                WebphoneForegroundService.checkRecovery(observed, status, directoryExecutor,
                    () -> !isDestroyed() && phoneView == observed && reconnectingPhone == null && portalUser > 0,
                    () -> {
                        boolean visibleDialer = webView == observed;
                        closePhone();
                        if (visibleDialer) openPhone();
                        else preparePhone();
                        WebphoneForegroundService.transferRecovery(observed, phoneView);
                    });
            }
            int route = status.optInt("route");
            phoneAudioRoute = route >= 0 && route <= 2 ? route : 0;
            webphoneAudio.select(phoneAudioRoute);
            WebphoneForegroundService.updateLine(status.optBoolean("online"));
            WebphoneForegroundService.applyIncomingCall(this, phoneView, status, callerDirectory);
            if (status.optBoolean("ringing")) {
                if (pendingAnswer != null && PortalNotifications.isRingingKey(pendingAnswer) && appVisible) {
                    pendingAnswer = null;
                    openPhone();
                    evaluateInDialer("window.rpAndroidAnswer?.();");
                }
            } else clearCallScreen();
            int action = status.optInt("action");
            if (webView != phoneView || ringingOnLockScreen) return;
            if (action == 1 && route == 0) pickPhoneContact();
            else if (action == 2 || (action == 3 && route != 0)) showExtensions(action == 3);
            else if (action == 4) showPortal();
            else if (action == 5) confirmReconnect();
        } catch (JSONException ignored) {}
    }

    static void declineCurrentRamal() {
        MainActivity activity = currentActivity.get();
        if (activity != null && !activity.isDestroyed() && activity.phoneView != null) {
            activity.evaluateInDialer("window.rpAndroidDecline?.();");
        } else WebphoneForegroundService.declineRetainedCall();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        receiveNotificationIntent(intent);
    }

    private void receiveNotificationIntent(Intent intent) {
        String section = intent == null ? null : intent.getStringExtra(PortalNotifications.PORTAL_SECTION);
        if (section == null) return;
        pendingSection = PortalNotifications.section(section);
        if (pendingSection == null) return;
        String key = intent.getStringExtra(PortalNotifications.ANSWER_KEY);
        if (PortalNotifications.isRingingKey(key)) pendingAnswer = key;
        if (PortalNotifications.PHONE.equals(pendingSection)) {
            String wakeKey = intent.getStringExtra(PortalNotifications.SHOW_CALL);
            if (Build.VERSION.SDK_INT >= 27 && PortalNotifications.isRingingKey(wakeKey)) {
                ringingOnLockScreen = true;
                setShowWhenLocked(true);
                setTurnScreenOn(true);
            }
            if (portalUser > 0 || phoneView != null) openPhone();
        } else {
            restoreDialerOnResume = false;
            showPortal();
            handlePortalSection();
        }
    }

    private void clearCallScreen() {
        if (Build.VERSION.SDK_INT >= 27 && ringingOnLockScreen) {
            ringingOnLockScreen = false;
            setTurnScreenOn(false);
            setShowWhenLocked(false);
        }
    }

    private void handlePortalSection() {
        if (pendingSection == null || portalView == null || PortalNotifications.PHONE.equals(pendingSection)) return;
        Uri page = pageUri(portalView);
        if (!isHttpsHost(page, "rodrinoxpro.com.br") || page.getPath() == null) return;
        if (!page.getPath().startsWith("/colaborador/oficial")) {
            if (portalUser > 0 && !"/colaborador/oficial/".equals(page.getPath())) {
                portalView.loadUrl(PortalRequest.ORIGIN + "/colaborador/oficial/");
            }
            return;
        }
        String label = PortalNotifications.MAIL.equals(pendingSection) ? "Minha caixa de e-mails"
            : PortalNotifications.ATTENDANCE.equals(pendingSection) ? "Central de Atendimento" : "Chat Interno";
        String section = pendingSection;
        portalView.evaluateJavascript(
            "(() => { const n=" + JSONObject.quote(label) + "; const e=[...document.querySelectorAll('button,a')].find(x=>x.textContent.trim().toLocaleLowerCase('pt-BR').includes(n.toLocaleLowerCase('pt-BR'))); if (!e) return false; e.click(); return true; })()",
            clicked -> {
                if (section.equals(pendingSection) && "true".equals(clicked)) pendingSection = null;
            });
    }

    private void evaluateInDialer(String command) {
        evaluateInDialer(phoneView, command);
    }

    static void evaluateInDialer(WebView view, String command) {
        if (!isWebphone(pageUri(view))) return;
        view.evaluateJavascript(
            "if (location.origin === 'https://suite.uservoz.com.br' "
            + "&& location.pathname === '/suite/softphone_web.php') { " + command + " }",
            null);
    }

    private void setDialerNumber(String number, boolean transfer) {
        evaluateInDialer("window.rpAndroidChooseNumber?.(" + JSONObject.quote(number) + ", " + transfer + ");");
    }

    private void pickPhoneContact() {
        if (pendingContactPage != null || directoryLoading || isFinishing()) return;
        Intent pick = new Intent(Intent.ACTION_PICK);
        pick.setType(ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE);
        try {
            pendingContactPage = pageUri(webView);
            startActivityForResult(pick, CONTACT_PHONE_REQUEST);
        } catch (ActivityNotFoundException error) {
            pendingContactPage = null;
            Toast.makeText(this, "O seletor de contatos não está disponível.", Toast.LENGTH_SHORT).show();
        }
    }

    private void readChosenContact(int resultCode, Intent data) {
        Uri phonePage = pendingContactPage;
        pendingContactPage = null;
        if (resultCode != RESULT_OK || data == null || phonePage == null || !phonePage.equals(pageUri(webView))) return;
        Uri contact = data.getData();
        if (contact == null || !"content".equals(contact.getScheme())) return;
        String[] columns = {ContactsContract.CommonDataKinds.Phone.NUMBER};
        try (Cursor cursor = getContentResolver().query(contact, columns, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String number = PhoneNumberUtils.extractNetworkPortion(cursor.getString(0));
                if (number != null && number.matches("\\+?[0-9*#]{1,30}")) {
                    setDialerNumber(number, false);
                    return;
                }
            }
        } catch (SecurityException | IllegalArgumentException ignored) {
            // The contacts provider may no longer grant access to the selected number.
        }
        Toast.makeText(this, "Não foi possível usar o número desse contato.", Toast.LENGTH_SHORT).show();
    }

    private void showExtensions(boolean transfer) {
        if (directoryLoading || pendingContactPage != null || isFinishing() || isDestroyed()) return;
        directoryLoading = true;
        Uri phonePage = pageUri(webView);
        String cookie = CookieManager.getInstance().getCookie(WebphoneDirectory.ENDPOINT);
        directoryExecutor.execute(() -> {
            try {
                List<WebphoneDirectory.Extension> extensions = WebphoneDirectory.load(cookie);
                runOnUiThread(() -> {
                    directoryLoading = false;
                    if (!isDialerPage(phonePage)) return;
                    showExtensionOptions(extensions, transfer);
                });
            } catch (IOException | JSONException error) {
                runOnUiThread(() -> {
                    directoryLoading = false;
                    if (isDialerPage(phonePage)) {
                        Toast.makeText(this, "Não foi possível carregar os ramais do portal.", Toast.LENGTH_SHORT).show();
                    }
                });
            }
        });
    }

    private boolean isDialerPage(Uri page) {
        return !isFinishing() && !isDestroyed() && isWebphone(page) && page.equals(pageUri(webView));
    }

    private void showExtensionOptions(List<WebphoneDirectory.Extension> extensions, boolean transfer) {
        int navy = Color.rgb(22, 39, 61);
        int light = Color.rgb(184, 206, 231);
        float density = getResources().getDisplayMetrics().density;
        int pad = Math.round(14 * density);
        int size = Math.round(48 * density);
        AlertDialog.Builder picker = new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(transfer ? "Transferir para um ramal" : "Ramais dos colaboradores")
            .setNegativeButton("Fechar", null);
        Uri phonePage = pageUri(webView);
        java.util.concurrent.ExecutorService photos = java.util.concurrent.Executors.newFixedThreadPool(2);
        android.util.LruCache<String, android.graphics.Bitmap> portraits = new android.util.LruCache<>(24);
        String agent = portalView.getSettings().getUserAgentString();
        java.util.Map<String, java.util.List<android.widget.ImageView>> waiting = new java.util.HashMap<>();
        android.widget.BaseAdapter rows = new android.widget.BaseAdapter() {
            public int getCount() { return extensions.size(); }
            public Object getItem(int i) { return extensions.get(i); }
            public long getItemId(int i) { return i; }
            public View getView(int i, View unused, android.view.ViewGroup parent) {
                WebphoneDirectory.Extension person = extensions.get(i);
                LinearLayout row = new LinearLayout(MainActivity.this);
                row.setGravity(Gravity.CENTER_VERTICAL);
                row.setPadding(pad, pad / 2, pad, pad / 2);
                row.setBackgroundColor(navy);
                FrameLayout avatar = new FrameLayout(MainActivity.this);
                android.graphics.drawable.GradientDrawable circle = new android.graphics.drawable.GradientDrawable();
                circle.setShape(android.graphics.drawable.GradientDrawable.OVAL);
                circle.setColor(Color.rgb(48, 77, 110));
                avatar.setBackground(circle);
                avatar.setClipToOutline(true);
                row.addView(avatar, size, size);
                TextView initials = new TextView(MainActivity.this);
                String label = person.name.isEmpty() ? person.number : person.name;
                String[] parts = label.trim().split("\\s+");
                initials.setText((parts[0].substring(0, 1) + (parts.length > 1 ? parts[parts.length - 1].substring(0, 1) : "")).toUpperCase(java.util.Locale.ROOT));
                initials.setGravity(Gravity.CENTER);
                initials.setTextColor(Color.WHITE);
                avatar.addView(initials, -1, -1);
                android.widget.ImageView image = new android.widget.ImageView(MainActivity.this);
                image.setScaleType(android.widget.ImageView.ScaleType.CENTER_CROP);
                avatar.addView(image, -1, -1);
                if (!person.photoPath.isEmpty()) {
                    android.graphics.Bitmap saved = portraits.get(person.photoPath);
                    if (saved != null) image.setImageBitmap(saved);
                    else if (!photos.isShutdown()) {
                        java.util.List<android.widget.ImageView> pending = waiting.get(person.photoPath);
                        if (pending != null) pending.add(image);
                        else {
                            java.util.List<android.widget.ImageView> targets = new java.util.ArrayList<>();
                            targets.add(image);
                            waiting.put(person.photoPath, targets);
                            String cookie = CookieManager.getInstance().getCookie(PortalRequest.ORIGIN + person.photoPath);
                            photos.execute(() -> {
                                android.graphics.Bitmap bitmap = loadExtensionPortrait(person.photoPath, size, cookie, agent);
                                handler.post(() -> {
                                    waiting.remove(person.photoPath);
                                    if (photos.isShutdown() || bitmap == null) return;
                                    portraits.put(person.photoPath, bitmap);
                                    for (android.widget.ImageView target : targets) target.setImageBitmap(bitmap);
                                });
                            });
                        }
                    }
                }
                LinearLayout info = new LinearLayout(MainActivity.this);
                info.setOrientation(LinearLayout.VERTICAL);
                info.setPadding(pad, 0, 0, 0);
                row.addView(info, new LinearLayout.LayoutParams(0, -2, 1));
                TextView name = new TextView(MainActivity.this);
                name.setText(label);
                name.setTextColor(Color.WHITE);
                name.setTextSize(16);
                info.addView(name);
                TextView detail = new TextView(MainActivity.this);
                detail.setText("Ramal " + person.number + (person.title.isEmpty() ? "" : " · " + person.title));
                detail.setTextColor(light);
                detail.setTextSize(14);
                info.addView(detail);
                return row;
            }
        };
        if (extensions.isEmpty()) picker.setMessage("Nenhum outro ramal ativo foi encontrado.");
        else picker.setAdapter(rows, (dialog, index) -> {
            if (!isDialerPage(phonePage)) return;
            WebphoneDirectory.Extension selected = extensions.get(index);
            if (!transfer) {
                setDialerNumber(selected.number, false);
                return;
            }
            new AlertDialog.Builder(this)
                .setTitle("Confirmar transferência")
                .setMessage(selected.label())
                .setNegativeButton("Cancelar", null)
                .setPositiveButton("Transferir", (confirm, button) -> {
                    if (isDialerPage(phonePage)) setDialerNumber(selected.number, true);
                })
                .show();
        });
        AlertDialog directory = picker.create();
        directory.setOnDismissListener(dialog -> photos.shutdownNow());
        directory.show();
        directory.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(navy));
        directory.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(light);
    }

    private android.graphics.Bitmap loadExtensionPortrait(String path, int size, String cookie, String agent) {
        java.net.HttpURLConnection connection = null;
        try {
            String address = PortalRequest.ORIGIN + path;
            if (cookie == null || cookie.isEmpty()) return null;
            connection = (java.net.HttpURLConnection) new java.net.URL(address).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(20000);
            connection.setRequestProperty("User-Agent", agent);
            connection.setRequestProperty("Accept", "image/*");
            connection.setRequestProperty("Cookie", cookie);
            if (connection.getResponseCode() != 200) return null;
            try (InputStream stream = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = stream.read(buffer)) != -1) {
                    if (output.size() + count > 8 * 1024 * 1024) return null;
                    output.write(buffer, 0, count);
                }
                byte[] data = output.toByteArray();
                android.graphics.BitmapFactory.Options options = new android.graphics.BitmapFactory.Options();
                options.inJustDecodeBounds = true;
                android.graphics.BitmapFactory.decodeByteArray(data, 0, data.length, options);
                if (options.outWidth <= 0 || options.outHeight <= 0) return null;
                options.inSampleSize = 1;
                while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > size * 2)
                    options.inSampleSize *= 2;
                options.inJustDecodeBounds = false;
                return android.graphics.BitmapFactory.decodeByteArray(data, 0, data.length, options);
            }
        } catch (IOException ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void stopWebphoneAudio() {
        phoneAudioRoute = 0;
        handler.removeCallbacks(refreshWebphoneAudio);
        if (webphoneAudio != null) webphoneAudio.release();
    }

    private void resetWebphoneDiagnostics() {
        handler.removeCallbacks(showWebphoneFailure);
        webphoneDiagnostics.reset();
    }

    private static boolean isHttpsHost(Uri uri, String host) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
            && host.equalsIgnoreCase(uri.getHost()) && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    static boolean isWebphone(Uri uri) {
        return isHttpsHost(uri, WEBPHONE_HOST) && WEBPHONE_PATH.equals(uri.getPath());
    }

    private boolean canGrantMicrophone(Uri origin) {
        if (origin == null || !"https".equalsIgnoreCase(origin.getScheme())) return false;
        String host = origin.getHost();
        if (host != null && (host.equals("rodrinoxpro.com.br") || host.endsWith(".rodrinoxpro.com.br"))) {
            return true;
        }
        Uri page = pageUri(webView);
        String path = page.getPath();
        return isHttpsHost(origin, WEBPHONE_HOST)
            && (isWebphone(page) || (isHttpsHost(page, "rodrinoxpro.com.br")
                && path != null && path.startsWith("/colaborador/")));
    }

    private void showMessage(String message, String buttonText) {
        showMessage(message, buttonText, this::createAndLoadWebView);
    }

    private void showMessage(String message, String buttonText, Runnable action) {
        if (isFinishing()) return;
        if (messageView != null) root.removeView(messageView);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(40, 40, 40, 40);
        panel.setBackgroundColor(Color.rgb(3, 22, 45));

        TextView title = new TextView(this);
        title.setText("Rodrinox Pro");
        title.setTextColor(Color.WHITE);
        title.setTextSize(24);
        title.setGravity(Gravity.CENTER);
        panel.addView(title);

        TextView detail = new TextView(this);
        detail.setText(message);
        detail.setTextColor(Color.LTGRAY);
        detail.setTextSize(15);
        detail.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        detailParams.topMargin = 24;
        panel.addView(detail, detailParams);

        Button retry = new Button(this);
        retry.setText(buttonText);
        retry.setOnClickListener(v -> {
            handler.removeCallbacks(loadTimeout);
            hideMessage();
            action.run();
        });
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        buttonParams.topMargin = 24;
        panel.addView(retry, buttonParams);

        messageView = panel;
        root.addView(messageView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private void hideMessage() {
        if (messageView != null) {
            root.removeView(messageView);
            messageView = null;
        }
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            );
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == MICROPHONE_PERMISSION_REQUEST && pendingMicrophoneRequest != null) {
            PermissionRequest request = pendingMicrophoneRequest;
            pendingMicrophoneRequest = null;
            Uri origin = request.getOrigin();
            boolean allowed = grantResults.length > 0 && canGrantMicrophone(origin);
            for (String resource : request.getResources()) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                    allowed &= checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                    allowed &= (isHttpsHost(origin, "rodrinoxpro.com.br") || isHttpsHost(origin, "www.rodrinoxpro.com.br"))
                        && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
                } else allowed = false;
            }
            if (allowed) request.grant(request.getResources()); else request.deny();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == CONTACT_PHONE_REQUEST) {
            readChosenContact(resultCode, data);
        } else if (requestCode == FILE_CHOOSER_REQUEST && filePathCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    public void onBackPressed() {
        if (isWebphone(pageUri(webView))) {
            webView.evaluateJavascript(
                "if (location.origin === 'https://suite.uservoz.com.br' "
                + "&& location.pathname === '/suite/softphone_web.php') { "
                + "const back = document.querySelector('#rp-app-dialer .rp-back'); "
                + "if (back) back.click(); else history.back(); }",
                null);
        } else if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideSystemBars();
        appVisible = true;
        if (portalView != null) portalView.onResume();
        if (phoneView != null) phoneView.onResume();
        if (restoreDialerOnResume && WebphoneForegroundService.hasRetainedPhone(portalUser)) {
            restoreDialerOnResume = false;
            openPhone();
        } else if (phoneView == null && WebphoneForegroundService.hasRetainedPhone(portalUser)) preparePhone();
        if (portalUser > 0) {
            keepBackgroundNotifications();
            InboxNotificationsWorker.refresh(this);
        }
        verifyPortalSession();
    }

    @Override
    protected void onPause() {
        appVisible = false;
        if (portalView != null) portalView.onPause();
        super.onPause();
    }

    @Override
    protected void onStop() {
        if (phoneAudioRoute == 0 && pendingContactPage == null && pendingMicrophoneRequest == null) retainPhone();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(loadTimeout);
        handler.removeCallbacks(verifySession);
        if (currentActivity.get() == this) currentActivity = new WeakReference<>(null);
        if (!retainPhone()) closePhone();
        directoryExecutor.shutdownNow();
        resetWebphoneDiagnostics();
        stopWebphoneAudio();
        if (pendingMicrophoneRequest != null) { pendingMicrophoneRequest.deny(); pendingMicrophoneRequest = null; }
        if (filePathCallback != null) filePathCallback.onReceiveValue(null);
        if (portalView != null) {
            portalView.destroy();
            portalView = null;
        }
        webView = null;
        super.onDestroy();
    }
}
