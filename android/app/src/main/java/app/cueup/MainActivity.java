package app.cueup;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * CueUp for Android: the website in a WebView, plus what a browser tab can't do well on a phone.
 * - "Share" a video link from YouTube or the browser to CueUp: it opens /share and starts a party.
 * - Party links (https://site/r/CODE) open in the app.
 * - The site's share and copy buttons use Android's share sheet and clipboard (window.CueUpNative).
 * - Fullscreen video, back button, no reload when the phone turns.
 * - Picking a video or a song from the phone to stream to the others (file chooser).
 */
public class MainActivity extends Activity {

    private static final String SITE = BuildConfig.SITE_URL;
    private static final String SITE_HOST = Uri.parse(SITE).getHost();

    private FrameLayout root;
    private WebView web;
    private View notice;
    private TextView noticeText;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private ValueCallback<Uri[]> pickCallback;
    private static final int PICK_FILE = 7;
    /** What to load again after the page's process died. */
    private String lastUrl = SITE + "/";
    private long diedAt = -CRASH_LOOP_MS;
    private static final long CRASH_LOOP_MS = 30_000;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        web = createWeb();
        root.addView(web, match());
        notice = buildNotice();
        notice.setVisibility(View.GONE);
        root.addView(notice, match());
        setContentView(root);
        setupEdgeToEdge();

        if (state != null && web.restoreState(state) != null) return;
        Intent intent = getIntent();
        // Opened again from the list of recent apps: what you shared back then started its party already.
        boolean old = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        String url = old && Intent.ACTION_SEND.equals(intent.getAction()) ? null : pageFor(intent);
        load(url != null ? url : SITE + "/");
    }

    private WebView createWeb() {
        WebView web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " CueUpAndroid/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "CueUpNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, ua, disposition, mime, length) -> openOutside(Uri.parse(url)));
        return web;
    }

    /**
     * The app is already open. Tapping its icon brings it back the way it was, party included.
     * Only something shared to CueUp or a party link leads to another page.
     */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String url = pageFor(intent);
        if (url == null) return;
        setIntent(intent);
        load(url);
    }

    /** The page an intent asks for, or null when it doesn't ask for one. */
    private static String pageFor(Intent intent) {
        if (intent == null) return null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text == null || text.trim().isEmpty()) return null;
            String title = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            return SITE + "/share?text=" + Uri.encode(text) + (title != null ? "&title=" + Uri.encode(title) : "");
        }
        Uri link = intent.getData();
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && link != null && isPartyLink(link)) return link.toString();
        return null;
    }

    /** Any app can send us a link. Only real addresses of our own site get in. */
    private static boolean isOurs(Uri uri) {
        return "https".equals(uri.getScheme()) && SITE_HOST.equals(uri.getEncodedAuthority());
    }

    private static boolean isPartyLink(Uri uri) {
        String path = uri.getPath();
        return isOurs(uri) && path != null && path.startsWith("/r/");
    }

    private void load(String url) {
        lastUrl = url;
        notice.setVisibility(View.GONE);
        web.loadUrl(url);
    }

    private void showNotice(int text) {
        noticeText.setText(text);
        notice.setVisibility(View.VISIBLE);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (fullscreenView != null) exitFullscreen();
        else if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        root.setBackgroundColor(getColor(R.color.bg));
        updateBarIcons();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    // ------------------------------------------------------------------ links

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return false;
            Uri uri = request.getUrl();
            if (isOurs(uri)) return false;
            openOutside(uri);
            return true;
        }

        /** Also called for the site's own steps from page to page, which don't load anything. */
        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            if (view == web && isOurs(Uri.parse(url))) lastUrl = url;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showNotice(R.string.offline);
        }

        /**
         * The phone ran out of memory and stopped the page. Without this the whole app would close.
         * Go back into the party, unless it happens again right away.
         */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            exitFullscreen();
            root.removeView(view);
            view.destroy();
            if (view != web) return true;
            web = createWeb();
            root.addView(web, 0, match());
            long now = SystemClock.elapsedRealtime();
            boolean again = now - diedAt < CRASH_LOOP_MS;
            diedAt = now;
            if (again) showNotice(R.string.crashed);
            else load(lastUrl);
            return true;
        }
    }

    /** Other sites, YouTube links, downloads: open them in the right app or the browser. */
    private void openOutside(Uri uri) {
        String scheme = uri.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // nothing on the phone can open it
        }
    }

    // ------------------------------------------------------------------ fullscreen video

    private class Chrome extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreenView != null) {
                callback.onCustomViewHidden();
                return;
            }
            fullscreenView = view;
            fullscreenCallback = callback;
            root.addView(view, match());
            web.setVisibility(View.INVISIBLE);
            root.setPadding(0, 0, 0, 0);
            setBarsHidden(true);
        }

        @Override
        public void onHideCustomView() {
            exitFullscreen();
        }

        /**
         * "File from your computer" on the site: let Android's picker choose a video or a song.
         * The page's own list has several types, and the ready-made intent may only take the first.
         * Some phones don't know .mkv and .flac and call them just "a file".
         */
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pickCallback != null) pickCallback.onReceiveValue(null);
            pickCallback = callback;
            try {
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*")
                        .putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"video/*", "audio/*", "application/x-matroska", "application/ogg", "application/octet-stream"});
                startActivityForResult(pick, PICK_FILE);
                return true;
            } catch (ActivityNotFoundException e) {
                pickCallback = null;
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE || pickCallback == null) return;
        pickCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        pickCallback = null;
    }

    private void exitFullscreen() {
        if (fullscreenView == null) return;
        root.removeView(fullscreenView);
        fullscreenView = null;
        if (fullscreenCallback != null) fullscreenCallback.onCustomViewHidden();
        fullscreenCallback = null;
        web.setVisibility(View.VISIBLE);
        setBarsHidden(false);
        root.requestApplyInsets();
    }

    private void setBarsHidden(boolean hidden) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            getWindow().getDecorView().setSystemUiVisibility(hidden
                    ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    : View.SYSTEM_UI_FLAG_VISIBLE);
            return;
        }
        WindowInsetsController c = getWindow().getInsetsController();
        if (c == null) return;
        if (hidden) {
            c.hide(WindowInsets.Type.systemBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } else {
            c.show(WindowInsets.Type.systemBars());
        }
    }

    // ------------------------------------------------------------------ system bars

    /** Draw behind the status bar like a normal Android 15 app, and keep the page out from under it. */
    private void setupEdgeToEdge() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (fullscreenView != null) return WindowInsets.CONSUMED;
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
        updateBarIcons();
    }

    private void updateBarIcons() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        WindowInsetsController c = getWindow().getInsetsController();
        if (c == null) return;
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        c.setSystemBarsAppearance(night ? 0 : light, light);
    }

    // ------------------------------------------------------------------ no connection, or the page died

    private View buildNotice() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int pad = dp(24);
        box.setPadding(pad, pad, pad, pad);
        box.setBackgroundColor(getColor(R.color.bg));

        TextView msg = noticeText = new TextView(this);
        msg.setTextColor(getColor(R.color.fg));
        msg.setTextSize(16);
        msg.setGravity(Gravity.CENTER);
        box.addView(msg);

        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setAllCaps(false);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(16);
        retry.setOnClickListener(v -> {
            load(lastUrl);
        });
        box.addView(retry, lp);
        return box;
    }

    // ------------------------------------------------------------------ bridge for the site

    /** window.CueUpNative on the page. Only opens the share sheet or writes text to the clipboard. */
    private class Bridge {
        @JavascriptInterface
        public void share(String title, String text, String url) {
            String body = text == null || text.isEmpty() ? url : (url == null || url.isEmpty() || text.contains(url) ? text : text + "\n" + url);
            Intent send = new Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, title)
                    .putExtra(Intent.EXTRA_TEXT, body);
            runOnUiThread(() -> startActivity(Intent.createChooser(send, getString(R.string.share_with))));
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = getSystemService(ClipboardManager.class);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("CueUp", text));
            });
        }
    }

    // ------------------------------------------------------------------ helpers

    private static FrameLayout.LayoutParams match() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
