import java.util.Properties

plugins {
    id("com.android.application")
}

// The site the app shows. Change it here if CueUp moves to another address.
val siteUrl = "https://cueup-app.vercel.app"

// Release signing: put storeFile, storePassword, keyAlias and keyPassword in keystore.properties (not in git).
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "app.cueup"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.cueup"
        minSdk = 26
        targetSdk = 35
        versionCode = 8
        versionName = "1.5.0"
        buildConfigField("String", "SITE_URL", "\"$siteUrl\"")
        manifestPlaceholders["siteHost"] = siteUrl.removePrefix("https://")
    }

    signingConfigs {
        if (keystoreProps.containsKey("storeFile")) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Without the key the result stays unsigned. A debug signature would look finished,
            // but phones refuse it as an update of the real app.
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
