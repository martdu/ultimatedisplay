plugins {
    id("com.android.application") version "8.8.0"
    id("org.jetbrains.kotlin.android") version "2.1.0"
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.0"
}

val udKeystorePath = System.getenv("UD_KEYSTORE_PATH")
    ?: "${System.getProperty("user.home")}/.android/ultimatedisplay.jks"
val udKeystoreFile = file(udKeystorePath)
val udVersionCodeProp = (findProperty("udVersionCode") as? String)?.toIntOrNull()

android {
    namespace = "dev.ultimatedisplay.receiver"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.ultimatedisplay.receiver"
        minSdk = 31
        targetSdk = 35
        versionCode = udVersionCodeProp ?: 10
        versionName = "2.2.0"

        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }

    if (udKeystoreFile.exists()) {
        signingConfigs {
            create("stable") {
                storeFile = udKeystoreFile
                storePassword = System.getenv("UD_KEYSTORE_PASS") ?: "ultimatedisplay-update-key"
                keyAlias = System.getenv("UD_KEY_ALIAS") ?: "ultimatedisplay"
                keyPassword = System.getenv("UD_KEY_PASS")
                    ?: System.getenv("UD_KEYSTORE_PASS")
                    ?: "ultimatedisplay-update-key"
            }
        }
    }

    buildTypes {
        getByName("debug") {
            if (udKeystoreFile.exists()) {
                signingConfig = signingConfigs.getByName("stable")
            }
        }
        getByName("release") {
            isMinifyEnabled = false
            if (udKeystoreFile.exists()) {
                signingConfig = signingConfigs.getByName("stable")
            }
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
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation(platform("androidx.compose:compose-bom:2025.02.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
}
