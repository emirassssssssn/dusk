package app.duskcord.xposed.tweaks

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.os.Process
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import app.duskcord.bridge.asDelegate
import app.duskcord.core.toNativeMap
import app.duskcord.xposed.DuskcordConstants
import app.duskcord.xposed.api.registerNativeAsyncMethod
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.logs.LogFileList
import app.duskcord.xposed.logs.LogFiles
import app.duskcord.xposed.tweak
import java.io.File

/** Folder in Downloads that saved logs go to. */
private const val EXPORT_FOLDER = "Duskcord"

/** Error that the app turns into a hint to allow the storage permission. Android 9 and older only. */
const val STORAGE_PERMISSION_ERROR = "storage-permission"

/**
 * `duskcord.logs.*` bridge methods, for the log files of Settings > Duskcord > Console.
 *
 * The app sends its logs with secrets already hidden, and only while the user has the switch on.
 * Files stay in the app's own storage until the user saves one to Downloads.
 */
val logSupport by tweak {
    val files = LogFiles(File(appInfo.dataDir, "${DuskcordConstants.FILES_DIR}/logs"), Process.myPid())

    /** `duskcord.logs.append(text) -> boolean`. Also called sync, right before the app closes after an error. */
    registerNativeMethod("duskcord.logs.append") { args ->
        val argv = args.asDelegate()
        val text by argv.string()
        files.append(text)
    }

    /** `duskcord.logs.list() -> { files }`, newest first. */
    registerNativeMethod("duskcord.logs.list") {
        LogFileList(files.files()).toNativeMap()
    }

    /** `duskcord.logs.read(name) -> string | null`, the end of a big file. */
    registerNativeAsyncMethod("duskcord.logs.read") { args ->
        val argv = args.asDelegate()
        val name by argv.string()
        files.read(name)
    }

    registerNativeMethod("duskcord.logs.delete") { args ->
        val argv = args.asDelegate()
        val name by argv.string()
        files.delete(name)
    }

    registerNativeMethod("duskcord.logs.clear") {
        files.clear()
        true
    }

    withAppContext { ctx ->
        /** `duskcord.logs.export(name) -> string`, where in Downloads the file went. */
        registerNativeAsyncMethod("duskcord.logs.export") { args ->
            val argv = args.asDelegate()
            val name by argv.string()
            exportLog(ctx, files, name)
        }
    }
}

/** Saves a copy of a log file as a text file in Downloads, where other apps and a computer can reach it. */
internal fun exportLog(ctx: Context, files: LogFiles, name: String): String {
    if (LogFiles.parseName(name) == null) throw IllegalArgumentException("Not a log file: $name")
    val displayName = name.removeSuffix(".log") + ".txt"

    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) exportWithMediaStore(ctx, files, name, displayName)
    else exportToFolder(ctx, files, name, displayName)
}

@RequiresApi(Build.VERSION_CODES.Q)
private fun exportWithMediaStore(ctx: Context, files: LogFiles, name: String, displayName: String): String {
    val resolver = ctx.contentResolver
    val folder = "${Environment.DIRECTORY_DOWNLOADS}/$EXPORT_FOLDER"
    val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
        put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
        put(MediaStore.MediaColumns.RELATIVE_PATH, folder)
        put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        ?: throw IllegalStateException("Android did not make the file in Downloads")

    try {
        val copied = resolver.openOutputStream(uri)?.use { files.copyTo(name, it) }
        if (copied != true) throw IllegalStateException("The log file is gone")
        resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (e: Throwable) {
        runCatching { resolver.delete(uri, null, null) }
        throw e
    }

    // Android adds a number when the name is taken
    val saved = resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
    }
    return "$folder/${saved ?: displayName}"
}

/** Android 9 and older. Needs the storage permission, which Discord asks for when it saves a picture. */
@Suppress("DEPRECATION")
private fun exportToFolder(ctx: Context, files: LogFiles, name: String, displayName: String): String {
    if (ctx.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED)
        throw SecurityException(STORAGE_PERMISSION_ERROR)

    val folder = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), EXPORT_FOLDER)
    folder.mkdirs()
    val target = generateSequence(1) { it + 1 }
        .map { if (it == 1) File(folder, displayName) else File(folder, displayName.replace(".txt", " ($it).txt")) }
        .first { !it.exists() }

    try {
        val copied = target.outputStream().use { files.copyTo(name, it) }
        if (!copied) throw IllegalStateException("The log file is gone")
    } catch (e: Throwable) {
        // No empty or half file in Downloads
        target.delete()
        throw e
    }

    // Without a scan, a computer and some file apps don't see the file until Android scans on its own
    MediaScannerConnection.scanFile(ctx, arrayOf(target.absolutePath), arrayOf("text/plain"), null)
    return "${Environment.DIRECTORY_DOWNLOADS}/$EXPORT_FOLDER/${target.name}"
}
