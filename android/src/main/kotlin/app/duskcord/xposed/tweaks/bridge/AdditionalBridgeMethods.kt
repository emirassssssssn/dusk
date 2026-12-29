package app.duskcord.xposed.tweaks.bridge

import app.duskcord.bridge.asDelegate
import app.duskcord.reloadApp
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.openFileGuarded
import app.duskcord.xposed.tweak
import java.io.File

/** One write at a time, as two to the same file would share the file that the text goes into first. */
private val writeLock = Any()

/**
 * `duskcord.fs.*` + `duskcord.app.*` bridge methods.
 */
val additionalBridgeMethods by tweak {
    registerNativeMethod("duskcord.app.reload") {
        reloadApp()
    }

    withAppContext { ctx ->
        registerNativeMethod("duskcord.fs.getConstants") {
            mapOf(
                "data" to ctx.dataDir.absolutePath,
                "files" to ctx.filesDir.absolutePath,
                "cache" to ctx.cacheDir.absolutePath,
            )
        }

        registerNativeMethod("duskcord.fs.delete") { args ->
            val argv = args.asDelegate()
            val path by argv.string()
            val f = File(path)
            if (f.isDirectory) f.deleteRecursively() else f.delete()
        }

        registerNativeMethod("duskcord.fs.move") { args ->
            val argv = args.asDelegate()
            val from by argv.string()
            val to by argv.string()
            FileMoves.move(ctx.filesDir, from, to)
        }

        registerNativeMethod("duskcord.fs.exists") { args ->
            val argv = args.asDelegate()
            val path by argv.string()
            File(path).exists()
        }

        registerNativeMethod("duskcord.fs.read") { args ->
            val argv = args.asDelegate()
            val path by argv.string()
            val file = File(path).also { it.openFileGuarded() }
            file.bufferedReader().use { it.readText() }
        }

        registerNativeMethod("duskcord.fs.write") { args ->
            val argv = args.asDelegate()
            val path by argv.string()
            val contents by argv.string()
            val file = File(path)
            if (file.isDirectory) throw Error("Path is a directory: $path")
            file.parentFile?.mkdirs()

            // Android may end the app in the middle of a write, and the file would be empty or cut off after that. So the
            // text goes into another file first, which then takes the place of the old one in a single step.
            synchronized(writeLock) {
                val incoming = File("$path.tmp")
                try {
                    incoming.writeText(contents)
                    if (!incoming.renameTo(file)) file.writeText(contents)
                } finally {
                    incoming.delete()
                }
            }

            null
        }
    }
}
