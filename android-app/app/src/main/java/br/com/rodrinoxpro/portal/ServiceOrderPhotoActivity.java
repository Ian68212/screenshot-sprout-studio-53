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
    private File cameraFile;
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
        verifyButton.setText("Conferir anexo na OS salva");
        verifyButton.setVisibility(android.view.View.GONE);
        verifyButton.setOnClickListener(v -> {
            verifying = true;
            closed = false;
            lastProgress = SystemClock.elapsedRealtime();
            verifyButton.setVisibility(android.view.View.GONE);
            status.setText("Reabrindo a OS " + number + " para conferir a foto…");
            reopenSavedOrder();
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
            saving = state.getBoolean("saving");
            verifying = saving;
            if (sent) { page.loadUrl(editor); return; }
            if (state.getBoolean("preparing") && cameraFile.length() > 0) { prepare(Uri.fromFile(cameraFile)); return; }
            if (state.getBoolean("picked")) {
                status.setText("A foto foi interrompida. Volte à OS e selecione a imagem novamente.");
                return;
            }
            status.setText("Aguardando a foto da OS " + number + "…");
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
        prepare(source);
    }

    private boolean picked;
    private void prepare(Uri source) {
        picked = true;
        status.setText("Preparando foto para a OS " + number + "…");
        new Thread(() -> {
            try {
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inJustDecodeBounds = true;
                try (InputStream in = getContentResolver().openInputStream(source)) { BitmapFactory.decodeStream(in, null, options); }
                if (options.outWidth <= 0 || options.outHeight <= 0) throw new IllegalArgumentException();
                options.inSampleSize = 1;
                while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 2560) options.inSampleSize *= 2;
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
                boolean encoded = oriented.compress(Bitmap.CompressFormat.JPEG, 88, bytes);
                oriented.recycle();
                if (!encoded) throw new IllegalArgumentException();
                final String jpeg = Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    image = jpeg;
                    status.setText("Abrindo a OS " + number + " no Bling…");
                    page.loadUrl(editor);
                });
            } catch (Exception e) {
                runOnUiThread(() -> status.setText("Não foi possível ler essa foto. Volte à ordem e escolha outra imagem."));
            }
        }).start();
    }

    private void reopenSavedOrder() {
        // A fragment change within Bling can retain the unsaved form. Verify in a fresh document.
        verifying = true;
        reopening = true;
        handler.removeCallbacks(poll);
        page.loadUrl("about:blank");
    }

    private void schedule(long delay) {
        handler.removeCallbacks(poll);
        if (!closed && !isFinishing() && !isDestroyed()) handler.postDelayed(poll, delay);
    }

    private void step() {
        if (closed || reopening || isFinishing()) return;
        String url = page.getUrl();
        if (!editor.equals(url)) {
            if (saving && (ORIGIN + "/ordem.servicos.php#list").equals(url)) {
                reopenSavedOrder();
                return;
            } else if (!sent && ((ORIGIN + "/index.php").equals(url) || (ORIGIN + "/ordem.servicos.php#list").equals(url))) {
                page.loadUrl(editor);
            } else if (url != null && !url.equals("about:blank")) {
                status.setText("OS " + number + " · Entre na sua conta do Bling para anexar a foto.");
            }
            schedule(900);
            return;
        }
        String phase = verifying ? "verify" : saving ? "saving" : sent ? "uploaded" : "prepare";
        String args = JSONObject.quote(order) + "," + JSONObject.quote(number) + "," + JSONObject.quote(token) + "," + JSONObject.quote(phase);
        page.evaluateJavascript("(" + stepScript + ")(" + args + ")", value -> {
            if (closed || isFinishing() || isDestroyed()) return;
            if (!editor.equals(page.getUrl())) { schedule(900); return; }
            if ("\"ready\"".equals(value) && !sent && image != null) {
                // The WebView delivers this only to the official top-level Bling origin.
                page.postWebMessage(new WebMessage(token + ":" + image), Uri.parse(ORIGIN));
                sent = true;
                lastProgress = SystemClock.elapsedRealtime();
                image = null;
                status.setText("Enviando a fotografia para a OS " + number + "…");
            } else if ("\"save\"".equals(value)) {
                saving = true;
                lastProgress = SystemClock.elapsedRealtime();
                status.setText("Salvando o anexo no Bling…");
            } else if ("\"confirmed\"".equals(value)) {
                closed = true;
                status.setText("Foto anexada e conferida no Bling · OS " + number);
                verifyButton.setVisibility(android.view.View.GONE);
                finishButton.requestFocus();
                return;
            } else if ("\"inspect\"".equals(value)) {
                status.setText("Confira o aviso do Bling abaixo. A gravação ainda não foi confirmada.");
            } else if ("\"wrong\"".equals(value)) {
                closed = true;
                status.setText("O número da OS aberta não corresponde à seleção. Volte às ordens.");
                return;
            }
            if (SystemClock.elapsedRealtime() - lastProgress > 45000) {
                status.setText(sent ? "Gravação ainda sem confirmação. Confira a tela do Bling antes de repetir."
                                    : "O Bling ainda não disponibilizou o campo de anexo desta OS.");
                if (sent) verifyButton.setVisibility(android.view.View.VISIBLE);
            }
            schedule(800);
        });
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("token", token);
        state.putBoolean("picked", picked);
        state.putBoolean("preparing", picked && !"galeria".equals(getIntent().getStringExtra("source")));
        state.putBoolean("sent", sent);
        state.putBoolean("saving", saving);
    }

    @Override protected void onDestroy() {
        closed = true;
        handler.removeCallbacks(poll);
        if (page != null) { page.stopLoading(); page.destroy(); }
        if (isFinishing() && cameraFile != null) cameraFile.delete();
        super.onDestroy();
    }
}
