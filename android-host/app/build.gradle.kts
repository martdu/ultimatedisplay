import java.util.Base64

plugins {
    id("com.android.application") version "8.8.0"
    id("org.jetbrains.kotlin.android") version "2.1.0"
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.0"
}

val udKeystoreFile = run {
    val envPath = System.getenv("UD_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
    if (envPath != null && file(envPath).exists()) {
        file(envPath)
    } else {
        val repoP12 = rootProject.file("../android-signing/ultimatedisplay-signing.p12")
        if (repoP12.exists()) {
            repoP12
        } else {
            val repoB64 = rootProject.file("../android-signing/ultimatedisplay-signing.p12.b64")
            if (repoB64.exists()) {
                val outFile = layout.buildDirectory.file("signing/ultimatedisplay-signing.p12").get().asFile
                outFile.parentFile.mkdirs()
                outFile.writeBytes(Base64.getMimeDecoder().decode(repoB64.readText()))
                outFile
            } else {
                file("${System.getProperty("user.home")}/.android/ultimatedisplay-signing.p12")
            }
        }
    }
}
val udVersionCodeProp = providers.gradleProperty("udVersionCode").orNull?.toIntOrNull()

android {
    namespace = "dev.ultimatedisplay.host"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.ultimatedisplay.host"
        minSdk = 31
        targetSdk = 35
        versionCode = udVersionCodeProp ?: 200
        versionName = "2.3.1"

        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }

    signingConfigs {
        getByName("debug") {
            if (udKeystoreFile.exists()) {
                storeFile = udKeystoreFile
                storeType = "PKCS12"
                storePassword = System.getenv("UD_KEYSTORE_PASS")?.ifBlank { null } ?: "ultimatedisplay-update-key"
                keyAlias = System.getenv("UD_KEY_ALIAS")?.ifBlank { null } ?: "ultimatedisplay"
                keyPassword = System.getenv("UD_KEY_PASS")?.ifBlank { null }
                    ?: System.getenv("UD_KEYSTORE_PASS")?.ifBlank { null }
                    ?: "ultimatedisplay-update-key"
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("debug")
        }
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
    }

    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation(platform("androidx.compose:compose-bom:2025.02.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.1")

    // Integriertes lokales WLAN-Debugging (ersetzt Shizuku vollständig)
    implementation("com.github.MuntashirAkon:libadb-android:3.1.1")
    implementation("org.conscrypt:conscrypt-android:2.5.3")
    implementation("org.lsposed.hiddenapibypass:hiddenapibypass:4.3")
}
