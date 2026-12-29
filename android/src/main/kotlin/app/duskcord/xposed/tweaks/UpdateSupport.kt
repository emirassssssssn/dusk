package app.duskcord.xposed.tweaks

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import app.duskcord.bridge.asDelegate
import app.duskcord.xposed.api.registerNativeAsyncMethod
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.httpClient
import app.duskcord.xposed.rethrowIfCancelled
import app.duskcord.xposed.tweak
import app.duskcord.xposed.updates.UpdateFileResult
import app.duskcord.xposed.updates.isUpdateFileUrl
import app.duskcord.xposed.updates.readCapped
import io.ktor.client.network.sockets.ConnectTimeoutException
import io.ktor.client.network.sockets.SocketTimeoutException
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.plugins.timeout
import io.ktor.client.request.header
import io.ktor.client.request.prepareGet
import io.ktor.client.statement.bodyAsChannel
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.utils.io.readAvailable
import kotlinx.coroutines.withTimeoutOrNull

private const val FETCH_TIMEOUT = 20_000L

/** Ends a fetch whose answer never finishes, which the timeout of the request may not see. */
private const val FETCH_DEADLINE = FETCH_TIMEOUT + 5_000L

/** The release build first. A debug build of the launcher has its own package. */
private val LAUNCHER_PACKAGES = listOf("app.duskcord.launcher", "app.duskcord.launcher.debug")
private const val LAUNCHER_ACTIVITY = "app.duskcord.launcher.MainActivity"

/**
 * `duskcord.updates.*` and `duskcord.launcher.*` bridge methods, for Settings > Duskcord > Updates.
 *
 * The app only learns that a release is out. The launcher downloads it, checks it and installs it.
 */
val updateSupport by tweak {
    /**
     * `duskcord.updates.fetch(url) -> { state: 'found', text } | { state: 'missing' } | { state: 'failed', reason, status? }`
     *
     * Goes around Discord's own connections, so the request carries nothing of Discord.
     */
    registerNativeAsyncMethod("duskcord.updates.fetch") { args ->
        val argv = args.asDelegate()
        val url by argv.string()

        fetchUpdateFile(url).toNativeMap()
    }

    /**
     * `duskcord.launcher.open() -> boolean`
     *
     * Opens the launcher like a tap on its icon does. `false` means that it is not on this phone.
     */
    withAppContext { ctx ->
        registerNativeMethod("duskcord.launcher.open") {
            openLauncher(ctx).also { opened -> if (!opened) log.i("The launcher is not installed") }
        }
    }
}

internal suspend fun fetchUpdateFile(url: String): UpdateFileResult {
    if (!isUpdateFileUrl(url)) return UpdateFileResult.Failed(UpdateFileResult.REFUSED)

    return try {
        withTimeoutOrNull(FETCH_DEADLINE) {
            httpClient.prepareGet(url) {
                timeout { requestTimeoutMillis = FETCH_TIMEOUT }
                header(HttpHeaders.CacheControl, "no-cache")
            }.execute { response ->
                when (response.status) {
                    HttpStatusCode.OK -> {
                        val channel = response.bodyAsChannel()
                        val bytes = readCapped { buffer, offset, length -> channel.readAvailable(buffer, offset, length) }
                        if (bytes == null) UpdateFileResult.Failed(UpdateFileResult.TOO_LARGE)
                        else UpdateFileResult.Found(bytes.decodeToString())
                    }

                    HttpStatusCode.NotFound -> UpdateFileResult.Missing
                    else -> UpdateFileResult.Failed(UpdateFileResult.HTTP, response.status.value)
                }
            }
        } ?: UpdateFileResult.Failed(UpdateFileResult.TIMEOUT)
    } catch (e: Throwable) {
        e.rethrowIfCancelled()
        val isTimeout = e is HttpRequestTimeoutException || e is ConnectTimeoutException || e is SocketTimeoutException
        UpdateFileResult.Failed(if (isTimeout) UpdateFileResult.TIMEOUT else UpdateFileResult.NETWORK)
    }
}

/** Opens the launcher like a tap on its icon does. False if it is not on this phone. */
internal fun openLauncher(ctx: Context): Boolean {
    for (launcher in LAUNCHER_PACKAGES) {
        // What a home screen sends, so a launcher that is already open comes to the front as it is
        val intent = Intent(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .setClassName(launcher, LAUNCHER_ACTIVITY)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)

        try {
            ctx.startActivity(intent)
            return true
        } catch (_: ActivityNotFoundException) {
        } catch (_: SecurityException) {
        }
    }

    return false
}
