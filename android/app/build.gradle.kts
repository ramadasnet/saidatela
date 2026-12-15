// Build script for the Saidatela Android child app module.
import com.github.triplet.gradle.androidpublisher.ResolutionStrategy
import java.time.OffsetDateTime
import java.time.temporal.IsoFields
import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.play.publisher)
}

// Apply the Google services plugin only when a real google-services.json is present,
// so the project still builds (without push notifications) on machines that lack it.
val googleServicesFile = file("google-services.json")
if (googleServicesFile.exists()) {
    apply(plugin = libs.plugins.google.services.get().pluginId)
} else {
    logger.warn("app/google-services.json not found: building without Firebase configuration (push notifications disabled).")
}

// Reads an environment value: environment variable first, then gradle.properties, then the given default.
fun envValue(name: String, default: String): String = providers.environmentVariable(name).orElse(providers.gradleProperty(name)).getOrElse(default)

// Escapes a string so it can be embedded in a BuildConfig String field.
fun quoted(value: String): String = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

val pairScheme = envValue("SDT_PAIR_SCHEME", "saidatela")

// Runs a git command in the repository and returns its trimmed output, or null when git is unavailable or fails.
fun gitOutput(vararg args: String): String? =
    runCatching {
        val exec = providers.exec { commandLine("git", *args); isIgnoreExitValue = true }
        if (exec.result.get().exitValue == 0) exec.standardOutput.asText.get().trim().ifEmpty { null } else null
    }.getOrNull()

// The version comes from the HEAD commit so rebuilding a commit gives the same version:
// versionCode is the number of commits on master's main line, versionName is <major>.<ISO year>.<ISO week><weekday> of the HEAD commit date.
// .github/workflows/publish.yml tags android-v<versionName>-<versionCode> with this same formula. Keep them together.
val appMajorVersion = 0
val gitIsShallow = gitOutput("rev-parse", "--is-shallow-repository") == "true"
val gitCommitCount = gitOutput("rev-list", "--count", "--first-parent", "HEAD")?.toIntOrNull()
val appVersionCode = gitCommitCount ?: 1
val appVersionName =
    gitOutput("log", "-1", "--format=%cI", "HEAD")?.let {
        val date = OffsetDateTime.parse(it).toLocalDate()
        val year = date.get(IsoFields.WEEK_BASED_YEAR) % 100
        val week = date.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR)
        "$appMajorVersion.$year.$week${date.dayOfWeek.value}"
    } ?: "$appMajorVersion.0.0"

android {
    namespace = "com.saidatela.app"
    // Compile against the newest SDK the AndroidX libraries require; targetSdk (runtime behaviour) is set separately.
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "com.saidatela.app"
        minSdk = 26
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersionName

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }

        // Only package the app's own languages so library translations do not advertise unsupported ones.
        // Keep in sync with res/xml/locales_config.xml.
        androidResources {
            localeFilters += listOf("en", "pt-rBR", "de")
        }

        // The deep link scheme is needed by the manifest intent filter.
        manifestPlaceholders["pairScheme"] = pairScheme

        // Environment specific values exposed to the app through BuildConfig.
        buildConfigField("String", "API_BASE_URL", quoted(envValue("SDT_API_BASE_URL", "http://10.0.2.2:3010")))
        buildConfigField("String", "PAIR_SCHEME", quoted(pairScheme))
        buildConfigField("int", "HEARTBEAT_ACTIVE_SECONDS", envValue("SDT_HEARTBEAT_ACTIVE_SECONDS", "60"))
        buildConfigField("int", "HEARTBEAT_IDLE_MINUTES", envValue("SDT_HEARTBEAT_IDLE_MINUTES", "15"))
        buildConfigField("int", "APPS_SYNC_HOURS", envValue("SDT_APPS_SYNC_HOURS", "24"))
        buildConfigField("int", "LOCATION_TIMEOUT_SECONDS", envValue("SDT_LOCATION_TIMEOUT_SECONDS", "30"))
        buildConfigField("String", "DNS_TUN_ADDRESS", quoted(envValue("SDT_DNS_TUN_ADDRESS", "10.111.222.1")))
        buildConfigField("String", "DNS_FAKE_SERVER", quoted(envValue("SDT_DNS_FAKE_SERVER", "10.111.222.3")))
        buildConfigField("String", "DOH_BASE_URL", quoted(envValue("SDT_DOH_BASE_URL", "https://dns.nextdns.io")))
    }

    // Release signing: the keystore properties file at SDT_RELEASE_PROPERTIES (storeFile, storePassword, keyAlias, keyPassword)
    // when set, else the individual SDT_RELEASE_* values (environment or gradle properties). Without either, the release APK is unsigned.
    // The file is read through providers.fileContents so the configuration cache tracks it, and a missing file only fails
    // release builds (checkReleaseSigning below), never debug builds or unit tests.
    val releasePropertiesPath = envValue("SDT_RELEASE_PROPERTIES", "")
    val releasePropertiesFile = if (releasePropertiesPath.isNotEmpty()) file(releasePropertiesPath) else null
    val releasePropertiesText = releasePropertiesFile?.let { providers.fileContents(layout.file(provider { it })).asText.orNull }
    val releaseProperties = Properties().apply { releasePropertiesText?.let { load(it.reader()) } }
    fun releaseValue(key: String, name: String): String =
        if (releasePropertiesFile != null) releaseProperties.getProperty(key, "") else envValue(name, "")
    val releaseStoreFile = releaseValue("storeFile", "SDT_RELEASE_STORE_FILE")
    signingConfigs {
        if (releaseStoreFile.isNotEmpty()) {
            create("release") {
                // A relative storeFile in the properties file is relative to that file.
                storeFile = releasePropertiesFile?.parentFile?.resolve(releaseStoreFile) ?: file(releaseStoreFile)
                storePassword = releaseValue("storePassword", "SDT_RELEASE_STORE_PASSWORD")
                keyAlias = releaseValue("keyAlias", "SDT_RELEASE_KEY_ALIAS")
                keyPassword = releaseValue("keyPassword", "SDT_RELEASE_KEY_PASSWORD")
            }
        }
    }
    // Why a release build can't be signed, checked only when a release variant is built.
    // SDT_RELEASE_REQUIRE_SIGNING=true (set by `make release`) also refuses an unsigned release.
    val releaseSigningProblem = when {
        releasePropertiesFile != null && releasePropertiesText == null -> "SDT_RELEASE_PROPERTIES points to $releasePropertiesFile, which can't be read"
        releaseStoreFile.isEmpty() && envValue("SDT_RELEASE_REQUIRE_SIGNING", "false").toBoolean() ->
            "Set SDT_RELEASE_PROPERTIES or the SDT_RELEASE_* signing settings (environment or gradle.properties) to build a signed release"
        else -> null
    }
    val checkReleaseSigning = tasks.register("checkReleaseSigning") {
        description = "Fails release builds whose signing settings are unusable."
        doLast { releaseSigningProblem?.let { throw GradleException(it) } }
    }
    // Release builds need complete Git history so versionCode stays monotonic for Google Play uploads.
    val releaseVersionProblem = when {
        gitIsShallow -> "Release builds require full Git history to compute a monotonic versionCode (run `git fetch --unshallow`)"
        gitCommitCount == null || gitCommitCount < 1 -> "Release builds require Git commit history to compute versionCode"
        else -> null
    }
    val checkReleaseVersion = tasks.register("checkReleaseVersion") {
        description = "Fails release builds when Git history cannot produce a valid versionCode."
        doLast { releaseVersionProblem?.let { throw GradleException(it) } }
    }
    // Play publishing sets this so a release cannot ship without Firebase. Local release builds
    // still warn and continue when app/google-services.json is absent.
    val releaseGoogleServicesProblem =
        if (envValue("SDT_RELEASE_REQUIRE_GOOGLE_SERVICES", "false").toBoolean() && !googleServicesFile.exists()) {
            "app/google-services.json is missing. Set the SDT_GOOGLE_SERVICES_JSON repository secret (Firebase config for com.saidatela.app) before publishing; without it the app has no push notifications."
        } else {
            null
        }
    val checkReleaseGoogleServices = tasks.register("checkReleaseGoogleServices") {
        description = "Fails a release build that must include Firebase but has no google-services.json."
        doLast { releaseGoogleServicesProblem?.let { throw GradleException(it) } }
    }
    tasks.matching { it.name == "preReleaseBuild" }.configureEach {
        dependsOn(checkReleaseSigning, checkReleaseVersion, checkReleaseGoogleServices)
    }

    buildTypes {
        release {
            signingConfigs.findByName("release")?.let { signingConfig = it }
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

// Play Console publishing. Tasks are always registered. Credentials are read only when present,
// so a machine without them can still configure and build. The publish workflow passes --track beta
// (open testing) for master pushes.
val playAccount = envValue("SDT_PLAY_SERVICE_ACCOUNT_FILE", "")
play {
    track.set("internal")
    defaultToAppBundles.set(true)
    if (playAccount.isNotEmpty()) {
        serviceAccountCredentials.set(file(playAccount))
        // Upload defaultConfig.versionCode unchanged and fail if Play has already used it. AUTO
        // would bump the code past Play's highest, so the uploaded bundle would no longer match
        // the android-v<versionName>-<versionCode> tag that publish.yml creates from the git count.
        resolutionStrategy.set(ResolutionStrategy.FAIL)
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    // AndroidX core, lifecycle and Compose
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.service)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.core)
    debugImplementation(libs.androidx.compose.ui.tooling)

    // Persistence
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.security.crypto)

    // Background work
    implementation(libs.androidx.work.runtime.ktx)

    // Networking and serialization
    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.coroutines.play.services)

    // Push notifications and location
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)
    implementation(libs.play.services.location)

    // QR code scanning
    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.mlkit.barcode.scanning)

    // Unit tests
    testImplementation(libs.junit)
    testImplementation(libs.kotlin.test)
    testImplementation(libs.kotlin.test.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
