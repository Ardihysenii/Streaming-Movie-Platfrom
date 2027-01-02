package app.midsnack

import android.app.UiModeManager
import android.content.*
import android.content.res.Configuration
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.view.*
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.*
import coil.load
import org.json.*
import java.util.concurrent.Executors

class MainActivity : SurfaceActivity() {
    private val io = Executors.newFixedThreadPool(3)
    private val saved by lazy { getSharedPreferences("tvList",0) }
    private var generation = 0
    private var selected = 0
    private var query = ""
    private var overlay: View? = null
    private var focusBefore: View? = null
    private val Int.dp get() = (this * resources.displayMetrics.density).toInt()
    private val screenW get() = resources.displayMetrics.widthPixels
    private val screenH get() = resources.displayMetrics.heightPixels
    private val dark = Color.rgb(14,14,16)
    private val muted = Color.rgb(193,193,198)
    private fun String.art(size:String) = if (startsWith("/")) "https://image.tmdb.org/t/p/$size$this" else null
    private fun JSONObject.text(key:String) = optString(key).takeUnless { it=="null" }.orEmpty()
    private fun JSONObject.name() = text("title").ifBlank { text("name") }
    private fun JSONObject.kind() = if (has("first_air_date") || text("media_type")=="tv") "tv" else "movie"
    private fun JSONObject.key() = kind()+"/"+optInt("id")
    private fun JSONObject.year() = (text("release_date")+text("first_air_date")).take(4)
    private fun JSONArray.items() = (0 until length()).mapNotNull { optJSONObject(it) }
    private fun label(value:String,size:Int,bold:Boolean=false) = TextView(this).apply {
        text=value
        textSize=size.toFloat()
        setTextColor(if (bold) Color.WHITE else muted)
        if (bold) typeface=Typeface.DEFAULT_BOLD
        setLineSpacing(0f,1.1f)
    }
    private fun column() = LinearLayout(this).apply { orientation=LinearLayout.VERTICAL }
    private fun row() = LinearLayout(this).apply { gravity=Gravity.CENTER_VERTICAL }
    private fun box(fill:Int,stroke:Int=0) = GradientDrawable().apply {
        cornerRadius=6.dp.toFloat()
        setColor(fill)
        if (stroke!=0) setStroke(2.dp,stroke)
    }
    private fun action(value:String,click:()->Unit) = Button(this).apply {
        text=value
        isAllCaps=false
        textSize=14f
        minWidth=0
        minimumWidth=0
        minHeight=0
        minimumHeight=0
        setPadding(15.dp,9.dp,15.dp,9.dp)
        layoutParams=LinearLayout.LayoutParams(-2,-2).apply { setMargins(0,4.dp,7.dp,4.dp) }
        fun paintFocus(focused:Boolean) {
            background=box(if(focused) Color.WHITE else 0x7229292e)
            setTextColor(if(focused) Color.BLACK else Color.WHITE)
        }
        paintFocus(false)
        setOnFocusChangeListener { _,focused -> paintFocus(focused) }
        setOnClickListener { click() }
    }
    private fun fetch(path:String, host:View, done:(JSONObject)->Unit) {
        val token=generation
        io.execute {
            val data=runCatching { readJson("$SITE/api/catalog/tmdb/$path") }.getOrNull()
            runOnUiThread {
                if (generation!=token || isDestroyed || !host.isAttachedToWindow) return@runOnUiThread
                if (data!=null) done(data)
                else if (host is LinearLayout) host.addView(action("Unable to load  ·  Retry") {
                    host.removeViewAt(host.childCount-1)
                    fetch(path,host,done)
                })
            }
        }
    }

    override fun onCreate(state:Bundle?) {
        super.onCreate(state)
        val tv=getSystemService(UiModeManager::class.java).currentModeType==Configuration.UI_MODE_TYPE_TELEVISION
        if (!tv && !(BuildConfig.DEBUG && intent.getBooleanExtra("previewTV",false))) {
            browser(SITE,"/")
            return
        }
        requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility=View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        root.post { home() }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (web == null && requestedOrientation == android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE) {
            overlay = null
            focusBefore = null
            home()
        }
    }

    private fun home() {
        generation++
        root.removeAllViews()
        val art=ImageView(this).apply { scaleType=ImageView.ScaleType.CENTER_CROP }
        root.addView(art,FrameLayout.LayoutParams(screenW*3/4,screenH*4/5,Gravity.END))
        fun shade(direction:GradientDrawable.Orientation,colors:IntArray) {
            root.addView(View(this).apply { background=GradientDrawable(direction,colors) })
        }
        shade(GradientDrawable.Orientation.LEFT_RIGHT,intArrayOf(dark,0xea0e0e10.toInt(),0x08000000))
        shade(GradientDrawable.Orientation.TOP_BOTTOM,intArrayOf(0xb0000000.toInt(),0x07000000,0x25000000,dark,dark))
        val page=column().apply { setPadding(screenW/22,18.dp,0,0) }
        root.addView(page)
        val nav=row()
        nav.addView(ImageView(this).apply { setImageResource(R.drawable.wordmark); setPadding(0,0,16.dp,0) },116.dp,35.dp)
        val tabs=listOf("Home","Series","Movies","My List","Search")
        tabs.forEachIndexed { index,tab ->
            nav.addView(action(tab){ selected=index; home() }.apply {
                if (selected==index) setCompoundDrawablesWithIntrinsicBounds(null,null,null,box(Color.RED).apply { setSize(16.dp,2.dp) })
            })
        }
        page.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled=false; addView(nav) })
        val info=column().apply { gravity=Gravity.CENTER_VERTICAL }
        val meta=label("MIDSNACK",12,true).apply { letterSpacing=.08f }
        val title=label("Loading…",34,true).apply { maxLines=2 }
        val description=label("",15).apply { maxLines=3; ellipsize=android.text.TextUtils.TruncateAt.END }
        info.addView(meta); info.addView(title); info.addView(description)
        val search=EditText(this).apply {
            hint="Search movies and series"
            setText(query)
            setSingleLine()
            imeOptions=EditorInfo.IME_ACTION_SEARCH
            setOnEditorActionListener { _,_,event ->
                if(event==null || event.action==KeyEvent.ACTION_UP) {
                    query=text.toString().trim().take(100)
                    getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(windowToken,0)
                    home()
                }
                true
            }
        }
        if(selected==4) page.addView(search,screenW*2/3,44.dp)
        page.addView(info,screenW/2,if(selected==4) screenH*32/100 else screenH*40/100)
        val shelves=column()
        page.addView(ScrollView(this).apply { isVerticalScrollBarEnabled=false; addView(shelves) },LinearLayout.LayoutParams(-1,0,1f))
        val current=nav.getChildAt(selected+1)
        if (selected==4 && query.isBlank()) search.requestFocus() else current.requestFocus()
        var initial=true
        fun show(item:JSONObject) {
            art.load(item.text("backdrop_path").art("w1280")) { crossfade(220) }
            meta.text=listOf(if(item.kind()=="tv") "SERIES" else "MOVIE",item.year(),"★ %.1f".format(item.optDouble("vote_average",0.0))).filter{it.isNotEmpty()}.joinToString("    •    ")
            title.text=item.name()
            description.text=item.text("overview")
        }
        fun shelf(name:String,path:String?=null,local:List<JSONObject> = emptyList()) {
            val block=column().apply { setPadding(0,0,0,14.dp) }
            shelves.addView(block)
            block.addView(label(name,18,true))
            fun populate(entries:List<JSONObject>) {
                block.removeViews(1,block.childCount-1)
                val items=entries.filter { it.optInt("id")>0 && !it.optBoolean("adult") && it.text("media_type")!="person" }
                if(items.isEmpty()) {
                    if(initial) title.text=if(selected==3) "Your list is empty" else "No titles found"
                    return
                }
                val rail=row()
                for(item in items) {
                    val tile=FrameLayout(this).apply {
                        contentDescription=item.name()
                        isFocusable=true
                        setPadding(4.dp,4.dp,4.dp,4.dp)
                        addView(label(item.name(),13,true).apply { gravity=Gravity.CENTER })
                        addView(ImageView(context).apply {
                            scaleType=ImageView.ScaleType.CENTER_CROP
                            load(item.text("poster_path").art("w342"))
                        })
                        setOnFocusChangeListener { v,f ->
                            v.background=if(f) box(0,Color.WHITE) else null
                            if(f) {
                                show(item)
                                block.requestRectangleOnScreen(Rect(0,0,block.width,block.height))
                            }
                        }
                        setOnClickListener { details(item) }
                    }
                    rail.addView(tile,screenH*21/100,screenH*32/100)
                }
                block.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled=false; addView(rail) })
                if(initial || (shelves.indexOfChild(block)==0 && currentFocus?.parent===nav)) { show(items.first()); initial=false }
            }
            if(path==null) populate(local) else {

                fetch(path,block){ populate(it.optJSONArray("results")?.items().orEmpty()) }
            }
        }
        when(selected) {
            0 -> { shelf("Trending today","trending/all/day/"); shelf("Popular movies","movie/popular/"); shelf("Top rated series","tv/top_rated/") }
            1,2 -> {
                val kind=if(selected==1) "tv" else "movie"
                shelf("Popular now","$kind/popular/")
                shelf("Top rated","$kind/top_rated/")
            }
            3 -> shelf("Saved on this TV",local=saved.all.values.mapNotNull { runCatching{ JSONObject(it.toString()) }.getOrNull() })
            4 -> if(query.isNotBlank()) shelf("Search results","search/multi/?query="+Uri.encode(query)) else title.text="Find a title"
        }
    }

    private fun details(item:JSONObject) {
        focusBefore=currentFocus
        root.getChildAt(root.childCount-1).visibility=View.INVISIBLE
        val panel=column().apply { setPadding(screenW/18,screenH/12,screenW/4,screenH/10) }
        val scroll=ScrollView(this).apply { background=GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,intArrayOf(dark,0xe8101010.toInt(),0x55000000)); addView(panel) }
        overlay=scroll
        root.addView(scroll)
        val back=action("‹  Back"){ navigateBack() }
        panel.addView(back)
        panel.addView(label(item.name(),34,true).apply { setPadding(0,16.dp,0,8.dp) })
        panel.addView(label(item.year()+"    •    "+item.text("overview"),16))
        val buttons=row().apply { setPadding(0,12.dp,0,12.dp) }
        fun play(season:Int=0,episode:Int=1) {
            startActivity(Intent(this,PlaybackActivity::class.java).putExtra("id",item.getInt("id")).putExtra("season",season).putExtra("episode",episode))
        }
        if(item.kind()=="movie") buttons.addView(action("▶  Play"){ play() })
        fun savedText()=if(saved.contains(item.key())) "✓  My List" else "+  My List"
        val save=action(savedText()) {}
        save.setOnClickListener {
            if(saved.contains(item.key())) saved.edit().remove(item.key()).apply()
            else saved.edit().putString(item.key(),item.toString()).apply()
            save.text=savedText()
        }
        buttons.addView(save)
        panel.addView(buttons)
        buttons.getChildAt(0).requestFocus()
        if(item.kind()=="tv") {
            val seasons=row()
            val episodes=column()
            panel.addView(HorizontalScrollView(this).apply { addView(seasons) })
            panel.addView(episodes)
            fetch(item.key()+"/",episodes){ data ->
                fun season(n:Int) {
                    episodes.removeAllViews()
                    val list=column()
                    episodes.addView(list)
                    fetch(item.key()+"/season/$n/",list){ response ->
                        response.optJSONArray("episodes")?.items().orEmpty().forEach { e ->
                            val number=e.optInt("episode_number")
                            list.addView(action("$number   "+e.text("name")){ play(n,number) })
                        }
                    }
                }
                val numbers=data.optJSONArray("seasons")?.items().orEmpty().map { it.optInt("season_number") }.filter { it>0 }
                numbers.forEach { n -> seasons.addView(action("Season $n"){ season(n) }) }
                numbers.firstOrNull()?.let { season(it) } ?: episodes.addView(label("No episodes available",16))
            }
        }
    }

    override fun navigateBack() {
        val panel=overlay
        if(panel!=null) {
            root.removeView(panel)
            overlay=null
            root.getChildAt(root.childCount-1).visibility=View.VISIBLE
            if(selected==3) home() else focusBefore?.requestFocus()
            focusBefore=null
        } else if(web==null && selected!=0) { selected=0; home() }
        else super.navigateBack()
    }
    override fun onDestroy() { io.shutdownNow(); super.onDestroy() }
}
