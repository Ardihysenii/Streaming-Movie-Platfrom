package app.midsnack

import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import android.graphics.Color
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewStartUpConfig
import java.util.concurrent.ForkJoinPool
import android.net.Uri
import android.os.*
import android.view.*
import android.webkit.*
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.widget.*
import androidx.media3.common.*
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

const val SITE = "https://streaming-movie-platfrom.vercel.app"
const val EMBED = "https://bingeapi.st"

fun readJson(url: String): JSONObject {
    val c = URL(url).openConnection() as HttpsURLConnection
    return try {
        c.instanceFollowRedirects = false
        c.connectTimeout = 9000
        c.readTimeout = 12000
        check(c.responseCode == 200)
        c.inputStream.bufferedReader().use { JSONObject(it.readText()) }
    } finally { c.disconnect() }
}

open class SurfaceActivity : ComponentActivity() {
    protected lateinit var root: FrameLayout
    protected var web: WebView? = null
    private var custom: View? = null
    private var callback: WebChromeClient.CustomViewCallback? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            setOnApplyWindowInsetsListener { v, i ->
                v.setPadding(i.systemWindowInsetLeft,i.systemWindowInsetTop,i.systemWindowInsetRight,i.systemWindowInsetBottom)
                i
            }
        }
        setContentView(root)
        onBackPressedDispatcher.addCallback(this,object: OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = navigateBack()
        })
    }

    @androidx.annotation.OptIn(WebViewCompat.ExperimentalAsyncStartUp::class)
    protected fun browser(origin: String, path: String) {
        val loading = ProgressBar(this)
        root.addView(loading,FrameLayout.LayoutParams(88,88,Gravity.CENTER))
        val config = WebViewStartUpConfig.Builder(ForkJoinPool.commonPool()).build()
        WebViewCompat.startUpWebView(applicationContext,config) {
            if (!isFinishing && !isDestroyed) openBrowser(origin,path,loading)
        }
    }
    private fun openBrowser(origin: String, path: String, loading: ProgressBar) {
        val view = WebView(this)
        web = view
        view.setBackgroundColor(Color.BLACK)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = origin != EMBED
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(view,false)
        view.webViewClient = object: WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                return r.url.scheme != "https" || (r.isForMainFrame && r.url.encodedAuthority != Uri.parse(origin).encodedAuthority)
            }
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                if (r.isForMainFrame) Toast.makeText(this@SurfaceActivity,"Unable to load. Check your connection.",Toast.LENGTH_LONG).show()
            }
        }
        root.addView(view,0)
        view.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(v: WebView, progress: Int) {
                if (progress >= 90) root.removeView(loading)
            }
            override fun onShowCustomView(v: View, cb: CustomViewCallback) {
                if (custom != null) return cb.onCustomViewHidden()
                custom = v
                callback = cb
                root.addView(v)
                v.requestFocus()
            }
            override fun onHideCustomView() = exitFull()
        }
        view.loadUrl(origin + path)
        view.requestFocus()
    }
    private fun exitFull() {
        custom?.let { root.removeView(it) }
        custom = null
        val old = callback
        callback = null
        old?.onCustomViewHidden()
    }
    protected open fun navigateBack() {
        val v = web
        if (custom != null) exitFull()
        else if (v != null && v.canGoBack() && this is MainActivity) v.goBack()
        else finish()
    }
    override fun onPause() { web?.onPause(); super.onPause() }
    override fun onResume() { super.onResume(); web?.onResume() }
    override fun onDestroy() {
        exitFull()
        web?.let { root.removeView(it); it.destroy() }
        super.onDestroy()
    }
}

class PlaybackActivity : SurfaceActivity() {
    private var visible=false
    override fun onStart() { super.onStart(); visible=true }
    private var player: ExoPlayer? = null
    private lateinit var key: String
    private lateinit var path: String
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        WindowCompat.getInsetsController(window,root).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val id = intent.getIntExtra("id",0)
        if (id <= 0) return finish()
        val season = intent.getIntExtra("season",0)
        val episode = intent.getIntExtra("episode",1)
        key = if (season > 0) "tv/$id/$season/$episode" else "movie/$id"
        path = "/embed/$key?autoplay=1&download=0&color=E50914"
        if (season > 0 || BuildConfig.STREAM_ORIGIN.isEmpty()) return browser(EMBED,path)
        root.addView(ProgressBar(this),FrameLayout.LayoutParams(96,96,Gravity.CENTER))
        Thread {
            val source = runCatching {
                val json = readJson(BuildConfig.STREAM_ORIGIN+"/v1/movie/$id")
                val entry = json.optJSONArray("sources")?.opt(0) ?: json.opt("source") ?: json
                val uri = Uri.parse(if (entry is JSONObject) entry.getString("url") else entry.toString())
                require(uri.scheme=="https" && !uri.host.isNullOrBlank() && uri.userInfo==null)
                val item = MediaItem.Builder().setUri(uri)
                when ((entry as? JSONObject)?.optString("type")) {
                    "hls" -> item.setMimeType(MimeTypes.APPLICATION_M3U8)
                    "dash" -> item.setMimeType(MimeTypes.APPLICATION_MPD)
                }
                item.build()
            }.getOrNull()
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                root.removeAllViews()
                if (source==null) browser(EMBED,path) else nativePlayer(source)
            }
        }.start()
    }
    private fun nativePlayer(item: MediaItem) {
        val exo = ExoPlayer.Builder(this).build()
        player = exo
        val view = PlayerView(this)
        view.player = exo
        root.addView(view)
        view.requestFocus()
        exo.addListener(object: Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                exo.release()
                player = null
                root.removeAllViews()
                browser(EMBED,path)
            }
        })
        exo.setMediaItem(item,getSharedPreferences("resume",0).getLong(key,0))
        exo.prepare()
        exo.playWhenReady = visible
    }
    override fun onStop() {
        visible=false
        player?.let {
            it.pause()
            getSharedPreferences("resume",0).edit().putLong(key, if(it.playbackState==Player.STATE_ENDED) 0 else it.currentPosition).apply()
        }
        super.onStop()
    }
    override fun onDestroy() { player?.release(); super.onDestroy() }
}
