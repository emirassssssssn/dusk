import com.android.build.api.artifact.SingleArtifact
import javax.inject.Inject

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.serialization)
}

kotlin {
    jvmToolchain(libs.versions.javaVersion.get().toInt())
}

/** The bundle's build configuration, so the app and its Phoenix pages show the same addresses. */
val buildEnv = rootProject.file("bundle/build.env").readLines()
    .map(String::trim)
    .filter { it.isNotEmpty() && !it.startsWith("#") && "=" in it }
    .associate { it.substringBefore('=') to it.substringAfter('=') }

val supportServerUrl = buildEnv.getValue("DUSKCORD_DISCORD_SERVER_URL").also {
    require(it.startsWith("https://") && it.none { char -> char == '"' || char == '\\' }) { "Unexpected support server address" }
}

val sourceRepositoryUrl = buildEnv["DUSKCORD_SOURCE_REPOSITORY_URL"].orEmpty().also {
    require(it.isEmpty() || (it.startsWith("https://") && it.none { char -> char == '"' || char == '\\' })) {
        "Unexpected source repository address"
    }
}

/** The last commit that changed the bundle, which the bundle's build writes after its version. */
val bundleCommit = runCatching {
    providers.exec {
        workingDir = rootProject.file("bundle")
        commandLine("git", "log", "-1", "--format=%h", "--abbrev=7", "--", ".")
        isIgnoreExitValue = true
    }.standardOutput.asText.get().trim()
}.getOrDefault("").ifEmpty { "local" }.also {
    require(it.all(Char::isLetterOrDigit)) { "Unexpected commit of the bundle" }
}

android {
    namespace = "app.duskcord.xposed"
    compileSdk = libs.versions.compileSdk.get().toInt()

    defaultConfig {
        applicationId = "app.duskcord.xposed"
        minSdk = libs.versions.minSdk.get().toInt()
        targetSdk = libs.versions.targetSdk.get().toInt()
        versionCode = 11713
        versionName = "1.17.13"
        buildConfigField("String", "SUPPORT_SERVER_URL", "\"$supportServerUrl\"")
        buildConfigField("String", "SOURCE_REPOSITORY_URL", "\"$sourceRepositoryUrl\"")
        buildConfigField("String", "BUNDLE_COMMIT", "\"$bundleCommit\"")
    }

    sourceSets {
        named("main") {
            kotlin.directories += "src/main/kotlin"
        }
    }

    @Suppress("UNCHECKED_CAST")
    val signing = rootProject.extra["releaseSigning"] as Map<String, String>?
    if (signing != null) {
        signingConfigs {
            create("release") {
                storeFile = rootProject.file(signing.getValue("KEYSTORE_FILE"))
                storePassword = signing.getValue("KEYSTORE_PASSWORD")
                keyAlias = signing.getValue("KEY_ALIAS")
                keyPassword = signing.getValue("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            isDebuggable = true
            isMinifyEnabled = false
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }

        release {
            isDebuggable = false
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.toVersion(libs.versions.javaVersion.get())
        targetCompatibility = JavaVersion.toVersion(libs.versions.javaVersion.get())
    }

    buildFeatures {
        buildConfig = true
    }

    testOptions {
        // Logger wraps android.util.Log; return default values so unit tests can run.
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    compileOnly(libs.xposed.api)

    implementation(project(":android:api"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.ktor.client.core)
    implementation(libs.ktor.client.cio)
    // The JavaScript engine that runs plugins in Discord's Phoenix client, which has none
    implementation(libs.quickjs.kt)

    testImplementation(libs.kotlin.test)
}

/**
 * The engine's native library for this computer. The app has the libraries for phones, so the unit tests load this one.
 */
val engineHost = configurations.dependencyScope("engineHost")
dependencies.add(engineHost.name, libs.quickjs.kt.jvm.map { "${it.group}:${it.name}:${it.version}@jar" })
val engineHostFiles = configurations.resolvable("engineHostFiles") { extendsFrom(engineHost.get()) }

val engineHostLibrary = tasks.register<Sync>("engineHostLibrary") {
    from(zipTree(engineHostFiles.map { it.singleFile })) { include("jni/**") }
    into(layout.buildDirectory.dir("engine-host"))
}

/** The JS bundle and its manifest from `:bundle`, per build type. Debug builds ship the development bundle. */
val bundles = listOf("debug", "release").associateWith { buildType ->
    val scope = configurations.dependencyScope("${buildType}Bundle")
    dependencies.add(scope.name, dependencies.project(":bundle", "${buildType}Bundle"))
    configurations.resolvable("${buildType}BundleFiles") { extendsFrom(scope.get()) }
}

/** The external plugins from `:bundle`, which the tests install. */
val externalPlugins = configurations.dependencyScope("externalPlugins")
dependencies.add(externalPlugins.name, dependencies.project(":bundle", "plugins"))
val externalPluginFiles = configurations.resolvable("externalPluginFiles") { extendsFrom(externalPlugins.get()) }

tasks.withType<Test>().configureEach {
    val plugins = objects.fileCollection().from(externalPluginFiles)
    inputs.files(plugins).withPathSensitivity(PathSensitivity.RELATIVE)
    jvmArgumentProviders.add { listOf("-Dduskcord.plugins=${plugins.singleFile}") }

    // The engine's loader takes the library from these two properties, when both are there
    val engineLibraries = engineHostLibrary.map { it.destinationDir.resolve("jni") }
    inputs.dir(engineLibraries).withPathSensitivity(PathSensitivity.RELATIVE)
    jvmArgumentProviders.add {
        val system = System.getProperty("os.name").lowercase()
        val (folder, file) = when {
            "windows" in system -> "windows" to "quickjs.dll"
            "mac" in system -> "macos" to "libquickjs.dylib"
            else -> "linux" to "libquickjs.so"
        }
        val machine = if (System.getProperty("os.arch") == "aarch64") "aarch64" else "x64"
        listOf(
            "-Dcom.dokar.quickjs.library.path=${engineLibraries.get().resolve("${folder}_$machine")}",
            "-Dcom.dokar.quickjs.library.name=$file",
        )
    }

    // The texts of the bundle that Duskcord's pages in Phoenix copy, which BundleTextsTest compares
    val bundleSources = rootProject.file("bundle/src")
    inputs.files(
        File(bundleSources, "themes/builtin.ts"),
        File(bundleSources, "themes/messages.tr.ts"),
        File(bundleSources, "plugins/messages.ts"),
        File(bundleSources, "plugins/start/settings/messages.tr.ts"),
    ).withPathSensitivity(PathSensitivity.RELATIVE)
    val bundleSourcesPath = bundleSources.absolutePath
    jvmArgumentProviders.add { listOf("-Dduskcord.bundleSources=$bundleSourcesPath") }

    // The built bundle, which the engine tests start as the app does in Phoenix. `-Pduskcord.testBundle=release`
    // gives them the bundle of the release build, which is smaller and has other names inside.
    val testBundle = providers.gradleProperty("duskcord.testBundle").getOrElse("debug")
    val builtBundle = objects.fileCollection().from(bundles.getValue(testBundle))
    inputs.files(builtBundle).withPathSensitivity(PathSensitivity.RELATIVE)
    jvmArgumentProviders.add { listOf("-Dduskcord.bundle=${builtBundle.singleFile}") }
}

/**
 * Copies the bundle and its manifest into the APK's assets, with what Duskcord needs in Phoenix: the bundle as plain
 * JavaScript, the layer it runs on, and the files that its pages show.
 */
abstract class BundleAssets @Inject constructor(private val fs: FileSystemOperations) : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.NAME_ONLY)
    abstract val bundle: ConfigurableFileCollection

    /** Phoenix has no React Native, so Duskcord reads these from the APK instead of the bundle. */
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.NAME_ONLY)
    abstract val phoenix: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun copy() {
        fs.sync {
            from(bundle) { include("duskcord.bundle", "manifest.json") }
            // Phoenix has no Hermes. Duskcord's own engine there takes JavaScript as text.
            from(bundle) {
                include("duskcord.js", "phoenix.js")
                into("phoenix")
            }
            from(phoenix) { into("phoenix") }
            into(outputDir)
        }
    }
}

// The APK of each build type, which :launcher ships.
configurations.consumable("debugModule")
configurations.consumable("releaseModule")

androidComponents {
    onVariants { variant ->
        artifacts.add("${variant.name}Module", variant.artifacts.get(SingleArtifact.APK))

        val assets = tasks.register<BundleAssets>("${variant.name}BundleAssets") {
            bundle.from(bundles.getValue(variant.buildType!!))
            phoenix.from(
                rootProject.files(
                    "LICENSE",
                    "bundle/src/updates/changelog.json",
                    "bundle/src/assets/DuskcordIcon.webp",
                    "bundle/src/assets/DuskcordLogo.webp",
                ),
            )
        }
        variant.sources.assets?.addGeneratedSourceDirectory(assets, BundleAssets::outputDir)
    }
}
