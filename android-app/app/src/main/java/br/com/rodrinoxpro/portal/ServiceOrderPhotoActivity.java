package br.com.rodrinoxpro.portal;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.util.AtomicFile;
import android.webkit.CookieManager;
import java.io.FileOutputStream;
import java.security.MessageDigest;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebMessage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.content.FileProvider;
import androidx.exifinterface.media.ExifInterface;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.util.Scanner;
import java.util.UUID;

public final class ServiceOrderPhotoActivity extends Activity {
    private static final String ORIGIN = "https://www.bling.com.br";
    private static final int PICK = 41;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView page;
    private TextView status;
    private Button finishButton, verifyButton;
    private long lastProgress;
    private File cameraFile, prepared;
    private Uri pickedUri;
    private String filename, lastLanding;
    private String order, number, token, stepScript, image, editor;
    private boolean sent, saving, verifying, closed, reopening;
    private final Runnable poll = this::step;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        order = getIntent().getStringExtra("order");
        number = getIntent().getStringExtra("number");
        if (order == null || !order.matches("[1-9][0-9]{0,17}") || number == null || !number.matches("[1-9][0-9]{0,17}")) {
            finish();
            return;
        }
        editor = ORIGIN + "/ordem.servicos.php#edit/" + order;
        token = state == null ? UUID.randomUUID().toString() : state.getString("token");
        if (token == null || !token.matches("[a-f0-9-]{36}")) { finish(); return; }
        File dir = new File(getCacheDir(), "os-camera");
        dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) {
            if (f.lastModified() < System.currentTimeMillis() - 86400000L) f.delete();
        }
        cameraFile = new File(dir, token + ".jpg");
        prepared = new File(dir, token + ".upload");
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(12, 8, 12, 8);
        status = new TextView(this);
        layout.addView(status);
        finishButton = new Button(this);
        finishButton.setText("Voltar às ordens");
        finishButton.setOnClickListener(v -> finish());
        layout.addView(finishButton);
        verifyButton = new Button(this);
        verifyButton.setText("Retomar envio da foto");
        verifyButton.setVisibility(android.view.View.GONE);
        verifyButton.setOnClickListener(v -> {
            saving = false;
            verifying = false;
            closed = false;
            lastProgress = SystemClock.elapsedRealtime();
            verifyButton.setVisibility(android.view.View.GONE);
            status.setText("Conferindo a foto na OS " + number + "…");
            openOrder(true);
        });
        layout.addView(verifyButton);
        page = new WebView(this);
        layout.addView(page, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(layout);
        try (Scanner scanner = new Scanner(getAssets().open("service-order-photo.js"), "UTF-8")) {
            stepScript = scanner.useDelimiter("\\A").next();
        } catch (Exception e) { status.setText("Não foi possível abrir o recurso de fotos."); return; }
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setDomStorageEnabled(true);
        page.getSettings().setAllowFileAccess(false);
        page.getSettings().setAllowContentAccess(false);
        page.getSettings().setUseWideViewPort(true);
        page.getSettings().setLoadWithOverviewMode(true);
        CookieManager.getInstance().setAcceptCookie(true);
        page.setWebChromeClient(new android.webkit.WebChromeClient());
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest req) {
                return !"https".equals(req.getUrl().getScheme());
            }
            @Override public void onPageFinished(WebView w, String url) {
                if (reopening && "about:blank".equals(url)) {
                    reopening = false;
                    w.loadUrl(editor);
                    return;
                }
                lastProgress = SystemClock.elapsedRealtime();
                schedule(0);
            }
        });
        if (state != null) {
            sent = state.getBoolean("sent");
            String source = state.getString("source");
            if (source != null) pickedUri = Uri.parse(source);
            if (prepared.isFile() || pickedUri != null) {
                prepare(pickedUri);
            } else {
                status.setText("Aguardando a foto da OS " + number + "…");
            }
            return;
        }
        choose();
    }

    private void choose() {
        try {
            boolean gallery = "galeria".equals(getIntent().getStringExtra("source"));
            Intent intent;
            if (gallery) {
                intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
            } else {
                Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".os.fotos", cameraFile);
                intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri);
                intent.setClipData(ClipData.newRawUri("Foto da OS", uri));
                intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            startActivityForResult(intent, PICK);
        } catch (Exception e) { status.setText("Não foi possível abrir a câmera ou a galeria. Volte à OS para escolher outra opção."); }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK) return;
        if (result != RESULT_OK) { finish(); return; }
        boolean gallery = "galeria".equals(getIntent().getStringExtra("source"));
        Uri source = gallery ? (data == null ? null : data.getData()) : Uri.fromFile(cameraFile);
        if (source == null || (gallery && !"content".equals(source.getScheme()))) {
            status.setText("A galeria não forneceu a imagem. Volte à OS para tentar novamente.");
            return;
        }
        pickedUri = source;
        prepare(source);
    }

    private byte[] encode(Uri source) throws Exception {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream in = getContentResolver().openInputStream(source)) { BitmapFactory.decodeStream(in, null, options); }
        if (options.outWidth <= 0 || options.outHeight <= 0) throw new IllegalArgumentException();
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 2400) options.inSampleSize *= 2;
        options.inJustDecodeBounds = false;
        Bitmap bitmap;
        try (InputStream in = getContentResolver().openInputStream(source)) { bitmap = BitmapFactory.decodeStream(in, null, options); }
        if (bitmap == null) throw new IllegalArgumentException();
        Matrix matrix = new Matrix();
        try (InputStream in = getContentResolver().openInputStream(source)) {
            ExifInterface exif = new ExifInterface(in);
            if (exif.isFlipped()) matrix.postScale(-1, 1);
            matrix.postRotate(exif.getRotationDegrees());
        } catch (java.io.IOException ignored) { }
        Bitmap oriented = Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(), bitmap.getHeight(), matrix, true);
        if (oriented != bitmap) bitmap.recycle();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        if (!oriented.compress(Bitmap.CompressFormat.JPEG, 88, bytes)) throw new java.io.IOException();
        oriented.recycle();
        return bytes.toByteArray();
    }

    private void prepare(Uri source) {
        status.setText("Preparando foto para a OS " + number + "…");
        new Thread(() -> {
            try {
                byte[] bytes;
                AtomicFile draft = new AtomicFile(prepared);
                if (prepared.isFile()) {
                    bytes = draft.readFully();
                } else {
                    bytes = encode(source);
                    if (bytes.length > 5 * 1024 * 1024) throw new java.io.IOException();
                    FileOutputStream out = draft.startWrite();
                    try { out.write(bytes); draft.finishWrite(out); }
                    catch (Exception err) { draft.failWrite(out); throw err; }
                }
                byte[] hash = MessageDigest.getInstance("SHA-256").digest(bytes);
                StringBuilder hex = new StringBuilder();
                for (int i = 0; i < 16; i++) hex.append(String.format(java.util.Locale.ROOT, "%02x", hash[i]));
                String name = "OS-" + number + "-" + hex + ".jpg";
                String jpeg = Base64.encodeToString(bytes, Base64.NO_WRAP);
                runOnUiThread(() -> {
                    if (closed || isFinishing() || isDestroyed()) return;
                    image = jpeg;
                    filename = name;
                    status.setText("Abrindo a OS " + number + " no Bling…");
                    openOrder(false);
                });
            } catch (Exception err) {
                runOnUiThread(() -> status.setText("Não foi possível preparar a foto. Volte à OS e escolha a imagem novamente."));
            }
        }).start();
    }

    private boolean bling(Uri url) {
        String host = url.getHost();
        return "https".equals(url.getScheme()) && ("www.bling.com.br".equals(host) || "bling.com.br".equals(host))
                && (url.getPort() == -1 || url.getPort() == 443) && url.getUserInfo() == null;
    }

    private boolean editor(Uri url) {
        return bling(url) && "/ordem.servicos.php".equals(url.getPath()) && ("edit/" + order).equals(url.getFragment());
    }

    private void openOrder(boolean refresh) {
        if (refresh) { reopening = true; page.loadUrl("about:blank"); }
        else page.loadUrl(editor);
        lastProgress = SystemClock.elapsedRealtime();
        schedule(600);
    }

    private void schedule(long ms) {
        handler.removeCallbacks(poll);
        if (!closed && !isFinishing() && !isDestroyed()) handler.postDelayed(poll, ms);
    }

    private void pauseForRetry(String reason) {
        closed = true;
        verifyButton.setVisibility(android.view.View.VISIBLE);
        status.setText(reason);
    }

    private void step() {
        if (closed || isFinishing() || image == null) return;
        String address = page.getUrl();
        if (address == null) { schedule(500); return; }
        Uri url = Uri.parse(address);
        if (!editor(url)) {
            status.setText("OS " + number + " · Entre no Bling. A foto será enviada após o acesso.");
            if (bling(url) && !address.equals(lastLanding)) {
                // Login can return to the home screen, the list, or a company selection.
                // Never interact with login fields or interrupt a second authentication step.
                String authenticatedPage = "Boolean(document.querySelector('.Profile-name')?.textContent.trim())"
                        + " || (['/inicio','/inicio/'].includes(location.pathname)"
                        + " && !document.querySelector('input[type=password]'))";
                page.evaluateJavascript(authenticatedPage, result -> {
                    if (closed || !address.equals(page.getUrl())) { schedule(500); return; }
                    if ("true".equals(result)) {
                        lastLanding = address;
                        if (saving) verifying = true;
                        openOrder(verifying);
                    } else schedule(700);
                });
            } else schedule(700);
            return;
        }
        lastLanding = null;
        if (saving && !verifying && SystemClock.elapsedRealtime() - lastProgress > 12000) {
            verifying = true;
            openOrder(true);
            return;
        }
        String phase = verifying ? "verify" : saving ? "saving" : "send";
        String args = JSONObject.quote(order) + "," + JSONObject.quote(number) + "," + JSONObject.quote(token)
                + "," + JSONObject.quote(filename) + "," + JSONObject.quote(phase) + "," + sent;
        page.evaluateJavascript("(" + stepScript + ")(" + args + ")", value -> {
            if (closed || !address.equals(page.getUrl())) { schedule(300); return; }
            switch (value == null ? "" : value) {
                case "\"ready\"":
                    sent = true;
                    lastProgress = SystemClock.elapsedRealtime();
                    Uri origin = Uri.parse("https://" + url.getHost());
                    page.postWebMessage(new WebMessage(token + ":" + image), origin);
                    status.setText("Enviando foto para a OS " + number + "…");
                    break;
                case "\"linked\"":
                    saving = true;
                    page.evaluateJavascript("(" + stepScript + ")(" + JSONObject.quote(order) + ","
                            + JSONObject.quote(number) + "," + JSONObject.quote(token) + "," + JSONObject.quote(filename)
                            + ",\"commit\",true)", ignored -> {});
                    lastProgress = SystemClock.elapsedRealtime();
                    status.setText("Salvando no Bling e conferindo a OS " + number + "…");
                    break;
                case "\"confirmed\"":
                    closed = true;
                    CookieManager.getInstance().flush();
                    prepared.delete();
                    cameraFile.delete();
                    status.setText("Foto anexada e conferida no Bling · OS " + number);
                    finishButton.requestFocus();
                    return;
                case "\"error\"":
                    pauseForRetry("O Bling não confirmou o anexo na OS " + number + ". A foto está guardada para retomar.");
                    return;
            }
            if (SystemClock.elapsedRealtime() - lastProgress > 50000) {
                pauseForRetry("O Bling ainda não confirmou a OS " + number + ". Confira o aviso na tela e toque em Retomar envio da foto.");
                return;
            }
            schedule(500);
        });
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("token", token);
        state.putString("source", pickedUri == null ? null : pickedUri.toString());
        state.putBoolean("sent", sent);
    }

    @Override protected void onDestroy() {
        closed = true;
        handler.removeCallbacks(poll);
        if (page != null) { page.stopLoading(); page.destroy(); }
        if (isFinishing()) {
            if (cameraFile != null) cameraFile.delete();
            if (prepared != null) prepared.delete();
        }
        super.onDestroy();
    }
}
