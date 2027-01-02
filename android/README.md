# MidSnack Android

Open this folder in Android Studio with JDK 17 or 21 and Android SDK 36.
Run the app configuration or use gradlew.bat assembleDebug. The test APK is in
app/build/outputs/apk/debug. Do not distribute a debug build as a release.

* Android TV and Google TV use the native remote interface. My List is local to
  the installation. This build does not sign TV users into their web profiles.
* Android phones load the existing production MidSnack mobile UI in WebView.
  WebView cookies are separate from Chrome. Main frame navigation stays on
  the configured origin. External identity redirects may require integration.
* On iPhone use Safari and Add to Home Screen. The web manifest covers the
  entire site. This Android project cannot produce an iOS binary.

## Playback

TV uses the BingeAPI embed by default. The provider controls its own player,
subtitles, ads, quality and D-pad behavior. Never put provider keys in the APK.
For an authorized direct movie source, configure streamOrigin in user Gradle
properties as an HTTPS origin implementing the repository worker contract
GET /v1/movie/{tmdbId}. Only include a public endpoint in the build.
The first stream is sent to Media3 for MP4, HLS or DASH with device-local
resume. Missing streams and playback errors fall back to the embed.
TV series currently use the embed. Test licenses, availability and controls on
physical devices before release.

## Testing

On an Android TV emulator launch normally. For a landscape phone emulator
with a debug build, use adb shell am start -S -n app.midsnack/.MainActivity --ez previewTV true.
Check directional navigation, selection, Back, search and saved titles. Run
gradlew.bat lintDebug before release. A release requires signing, TV launcher
artwork validation, privacy disclosures and distribution rights.
