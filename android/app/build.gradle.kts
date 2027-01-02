plugins {
    id("com.android.application") version "8.13.2"
    id("org.jetbrains.kotlin.android") version "2.0.21"
}
android {
    namespace = "app.midsnack"
    compileSdk = 36
    defaultConfig {
        applicationId = "app.midsnack"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1"
        val origin = providers.gradleProperty("streamOrigin").orNull.orEmpty()
        require(origin.isEmpty() || origin.matches(Regex("https://[a-zA-Z0-9.-]+")))
        buildConfigField("String", "STREAM_ORIGIN", "\"" + origin + "\"")
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.activity:activity:1.11.0")
    implementation("androidx.media3:media3-exoplayer:1.8.0")
    implementation("androidx.media3:media3-exoplayer-hls:1.8.0")
    implementation("androidx.media3:media3-exoplayer-dash:1.8.0")
    implementation("androidx.media3:media3-ui:1.8.0")
    implementation("io.coil-kt:coil:2.7.0")
}
