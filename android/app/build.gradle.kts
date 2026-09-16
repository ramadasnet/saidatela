// Build script for the Chapperone Android child app module.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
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

val pairScheme = envValue("CHAPPERONE_PAIR_SCHEME", "chapperone")

android {
    namespace = "net.ramadasnet.chapperone"
    compileSdk = 35

    defaultConfig {
        applicationId = "net.ramadasnet.chapperone"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }

        // The deep link scheme is needed by the manifest intent filter.
        manifestPlaceholders["pairScheme"] = pairScheme

        // Environment specific values exposed to the app through BuildConfig.
        buildConfigField("String", "API_BASE_URL", quoted(envValue("CHAPPERONE_API_BASE_URL", "http://10.0.2.2:3010")))
        buildConfigField("String", "PAIR_SCHEME", quoted(pairScheme))
        buildConfigField("int", "HEARTBEAT_ACTIVE_SECONDS", envValue("CHAPPERONE_HEARTBEAT_ACTIVE_SECONDS", "60"))
        buildConfigField("int", "HEARTBEAT_IDLE_MINUTES", envValue("CHAPPERONE_HEARTBEAT_IDLE_MINUTES", "15"))
        buildConfigField("int", "APPS_SYNC_HOURS", envValue("CHAPPERONE_APPS_SYNC_HOURS", "24"))
        buildConfigField("int", "LOCATION_TIMEOUT_SECONDS", envValue("CHAPPERONE_LOCATION_TIMEOUT_SECONDS", "30"))
        buildConfigField("String", "DNS_TUN_ADDRESS", quoted(envValue("CHAPPERONE_DNS_TUN_ADDRESS", "10.111.222.1")))
        buildConfigField("String", "DNS_FAKE_SERVER", quoted(envValue("CHAPPERONE_DNS_FAKE_SERVER", "10.111.222.3")))
        buildConfigField("String", "DOH_BASE_URL", quoted(envValue("CHAPPERONE_DOH_BASE_URL", "https://dns.nextdns.io")))
    }

    buildTypes {
        release {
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
