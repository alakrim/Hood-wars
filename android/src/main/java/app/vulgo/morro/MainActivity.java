package app.vulgo.morro;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.DisplayCutout;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;

/**
 * Vulgo on Android: one full-screen WebView playing the same build as the web (../dist, packed as the APK's assets).
 *
 * <p>The files are served from https://appassets.androidplatform.net, a host Android reserves for exactly this, so
 * the page gets a secure origin: IndexedDB saves, Web Audio and WebGL behave as they do in Chrome, and nothing ever
 * leaves the phone.
 */
public final class MainActivity extends Activity {
  static final String HOST = "appassets.androidplatform.net";
  static final String HOME = "https://" + HOST + "/index.html";
  /** --bg in style.css: the noite behind everything, and the bars around a camera notch. */
  private static final int NOITE = 0xFF05070D;
  /** Back is the Escape key: true when the page used it (a window, a popover or a selection closed). */
  private static final String ESCAPE =
      "(function(){var e=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});"
          + "document.body.dispatchEvent(e);return e.defaultPrevented;})()";

  private WebView web;

  @Override
  protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    if (Build.VERSION.SDK_INT >= 28) {
      WindowManager.LayoutParams lp = getWindow().getAttributes();
      lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
      getWindow().setAttributes(lp);
    }
    if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
      WebView.setWebContentsDebuggingEnabled(true); // chrome://inspect on a desktop, for ?perf-style checks
    }

    FrameLayout root = new FrameLayout(this);
    root.setBackgroundColor(NOITE);
    // The HUD hugs the screen edges: keep it out from under a camera notch, with plain dark bars there.
    root.setOnApplyWindowInsetsListener((v, insets) -> {
      int l = 0, t = 0, r = 0, b = 0;
      if (Build.VERSION.SDK_INT >= 28) {
        DisplayCutout c = insets.getDisplayCutout();
        if (c != null) {
          l = c.getSafeInsetLeft();
          t = c.getSafeInsetTop();
          r = c.getSafeInsetRight();
          b = c.getSafeInsetBottom();
        }
      }
      v.setPadding(l, t, r, b);
      return insets;
    });

    web = new WebView(this);
    web.setBackgroundColor(NOITE);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setSupportZoom(false);
    s.setTextZoom(100); // the HUD is laid out in px; the phone's font size setting would break it
    web.setWebViewClient(new Local());
    root.addView(web, new FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    setContentView(root);
    web.loadUrl(HOME);

    if (Build.VERSION.SDK_INT >= 33) {
      getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
          OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    }
  }

  /** Android 12 and older. */
  @Override
  @SuppressWarnings("deprecation")
  public void onBackPressed() {
    back();
  }

  /**
   * Back closes what Esc closes on a desktop (the top window, a popover, a selected squad). With nothing left to
   * close, the game goes to the background instead of quitting: a stray swipe never throws a fight away.
   */
  private void back() {
    web.evaluateJavascript(ESCAPE, (used) -> {
      if (!"true".equals(used)) moveTaskToBack(true);
    });
  }

  @Override
  protected void onResume() {
    super.onResume();
    web.onResume();
    web.resumeTimers();
    immersive();
  }

  @Override
  protected void onPause() {
    web.onPause(); // the page goes hidden: the audio engine suspends and the fight's clock stops
    web.pauseTimers();
    super.onPause();
  }

  @Override
  public void onWindowFocusChanged(boolean focus) {
    super.onWindowFocusChanged(focus);
    if (focus) immersive();
  }

  @Override
  protected void onDestroy() {
    if (web != null) {
      ((FrameLayout) web.getParent()).removeView(web);
      web.destroy();
      web = null;
    }
    super.onDestroy();
  }

  /** Full screen; the system bars come back for a moment with an edge swipe. */
  @SuppressWarnings("deprecation")
  private void immersive() {
    if (Build.VERSION.SDK_INT >= 30) {
      WindowInsetsController c = getWindow().getInsetsController();
      if (c != null) {
        c.hide(WindowInsets.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
      }
    } else {
      getWindow().getDecorView().setSystemUiVisibility(
          View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
              | View.SYSTEM_UI_FLAG_FULLSCREEN
              | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
              | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
              | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
              | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }
  }

  /** Serves the web build out of the APK. Anything else (the game links nowhere) opens outside, in the browser. */
  private final class Local extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
      Uri u = req.getUrl();
      if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return null;
      String path = u.getPath();
      if (path == null || path.isEmpty() || path.equals("/")) path = "/index.html";
      String name = path.substring(1);
      if (name.contains("..")) return missing();
      try {
        InputStream in = getAssets().open(name);
        String mime = mime(name);
        return new WebResourceResponse(mime, mime.startsWith("text/") ? "utf-8" : null, in);
      } catch (IOException e) {
        return missing();
      }
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
      Uri u = req.getUrl();
      if (HOST.equals(u.getHost())) return false;
      try {
        startActivity(new Intent(Intent.ACTION_VIEW, u));
      } catch (RuntimeException ignored) {
        // no browser: stay in the game
      }
      return true;
    }
  }

  private static WebResourceResponse missing() {
    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
  }

  /** Module scripts need an exact type; everything Vite emits is covered. */
  static String mime(String name) {
    String n = name.toLowerCase(java.util.Locale.ROOT);
    if (n.endsWith(".html")) return "text/html";
    if (n.endsWith(".js") || n.endsWith(".mjs")) return "text/javascript";
    if (n.endsWith(".css")) return "text/css";
    if (n.endsWith(".json")) return "application/json";
    if (n.endsWith(".webmanifest")) return "application/manifest+json";
    if (n.endsWith(".svg")) return "image/svg+xml";
    if (n.endsWith(".woff2")) return "font/woff2";
    if (n.endsWith(".woff")) return "font/woff";
    if (n.endsWith(".wasm")) return "application/wasm";
    return "application/octet-stream";
  }
}
