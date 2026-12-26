import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
}

fun readPluginVersion(): String {
    val pluginJson = rootProject.file("../../plugin.json")
    if (pluginJson.exists()) {
        val text = pluginJson.readText()
        val m = Regex("\"version\"\\s*:\\s*\"([^\"]+)\"").find(text)
        if (m != null) return m.groupValues[1]
    }
    return "0.4.0"
}

val gitCommitHash = providers.exec {
    commandLine("git", "rev-parse", "--short", "HEAD")
    isIgnoreExitValue = true
}.standardOutput.asText.map { it.trim().ifEmpty { "dev" } }.getOrElse("dev")
val appVersionName = readPluginVersion()
val versionParts = appVersionName.split(".").mapNotNull { it.toIntOrNull() }
val computedVersionCode =
    (versionParts.getOrElse(0) { 0 } * 10000) +
        (versionParts.getOrElse(1) { 4 } * 100) +
        versionParts.getOrElse(2) { 0 }

android {
    namespace = "com.jerryxiong.agybot"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.jerryxiong.agybot"
        minSdk = 26
        targetSdk = 36
        versionCode = maxOf(1, computedVersionCode)
        versionName = appVersionName

        buildConfigField("String", "GIT_COMMIT", "\"$gitCommitHash\"")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    val keystorePropsFile = rootProject.file("keystore.local.properties")
    val keystoreProps = Properties().apply {
        if (keystorePropsFile.exists()) {
            keystorePropsFile.inputStream().use { load(it) }
        }
    }

    signingConfigs {
        val rawStoreFile = keystoreProps.getProperty("storeFile") ?: keystoreProps.getProperty("KEYSTORE_FILE")
        if (keystorePropsFile.exists() && !rawStoreFile.isNullOrBlank()) {
            val resolvedStore = rootProject.file(rawStoreFile.trim())
            require(resolvedStore.exists()) {
                "Configured release keystore not found at: ${resolvedStore.absolutePath}"
            }
            create("release") {
                storeFile = resolvedStore
                storePassword = (keystoreProps.getProperty("storePassword") ?: keystoreProps.getProperty("KEYSTORE_PASSWORD"))?.trim()
                keyAlias = (keystoreProps.getProperty("keyAlias") ?: keystoreProps.getProperty("KEY_ALIAS"))?.trim()
                keyPassword = (keystoreProps.getProperty("keyPassword") ?: keystoreProps.getProperty("KEY_PASSWORD"))?.trim()
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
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
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.activity.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)

    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.okhttp)

    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)

    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.zxing.core)

    implementation(libs.coil.compose)
    implementation(libs.coil.network.okhttp)

    debugImplementation(libs.androidx.compose.ui.tooling)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}
