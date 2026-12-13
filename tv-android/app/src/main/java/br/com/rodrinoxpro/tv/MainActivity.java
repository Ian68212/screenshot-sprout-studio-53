package br.com.rodrinoxpro.tv;
import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.net.Uri;
import android.widget.FrameLayout;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.view.Gravity;

public class MainActivity extends Activity {
 private static final String HOME="https://rodrinoxpro.com.br/tv";
 private WebView web;
 private FrameLayout root;
 private View error;
 private void immersive(){
  getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY|View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
 }
 private boolean allowed(Uri uri){return "https".equals(uri.getScheme())&&("rodrinoxpro.com.br".equals(uri.getHost())||"www.rodrinoxpro.com.br".equals(uri.getHost()))&&("/tv".equals(uri.getPath())||"/tv/".equals(uri.getPath())||"/colaborador/tv-player.html".equals(uri.getPath()));}
 @Override public void onCreate(Bundle state){super.onCreate(state);getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);immersive();
 root=new FrameLayout(this);root.setBackgroundColor(Color.BLACK);web=new WebView(this);web.setBackgroundColor(Color.BLACK);root.addView(web,new FrameLayout.LayoutParams(-1,-1));setContentView(root);
 WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setMediaPlaybackRequiresUserGesture(false);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSupportMultipleWindows(false);settings.setUserAgentString(settings.getUserAgentString()+" RodrinoxTV/1.0.0");
 CookieManager.getInstance().setAcceptCookie(false);
 web.setWebViewClient(new WebViewClient(){
  @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return request.isForMainFrame()&&!allowed(request.getUrl());}
  @Override public boolean shouldOverrideUrlLoading(WebView view,String url){return !allowed(Uri.parse(url));}
  @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError err){if(request.isForMainFrame())showError();}
  @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,WebResourceResponse response){if(request.isForMainFrame())showError();}
  @Override public void onPageFinished(WebView view,String url){immersive();}
 });
 web.setWebChromeClient(new WebChromeClient());web.loadUrl(HOME);
 }
 private void showError(){if(error!=null)return;LinearLayout box=new LinearLayout(this);box.setGravity(Gravity.CENTER);box.setOrientation(LinearLayout.VERTICAL);box.setBackgroundColor(Color.rgb(8,26,45));TextView msg=new TextView(this);msg.setText("Conexão indisponível · Rodrinox Pro TV");msg.setTextColor(Color.WHITE);msg.setTextSize(24);Button retry=new Button(this);retry.setText("Reconectar");box.addView(msg);box.addView(retry);root.addView(box,new FrameLayout.LayoutParams(-1,-1));error=box;retry.setOnClickListener(v->{root.removeView(error);error=null;web.loadUrl(HOME);});retry.requestFocus();}
 @Override public void onWindowFocusChanged(boolean focused){super.onWindowFocusChanged(focused);if(focused)immersive();}
 @Override protected void onResume(){super.onResume();if(web!=null)web.onResume();immersive();}
 @Override protected void onPause(){if(web!=null)web.onPause();super.onPause();}
 @Override protected void onDestroy(){if(web!=null){root.removeView(web);web.destroy();}super.onDestroy();}
}
