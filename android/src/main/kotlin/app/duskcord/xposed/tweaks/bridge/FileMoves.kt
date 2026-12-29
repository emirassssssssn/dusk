package app.duskcord.xposed.tweaks.bridge

import java.io.File

/** Moves files inside the app's own files, for `duskcord.fs.move`. */
internal object FileMoves {
    /** Whether [file] is inside [dir], with both made canonical, so that `..` and links can't lead out of it. */
    fun isInside(dir: File, file: File): Boolean {
        val root = dir.canonicalFile
        val path = file.canonicalFile
        return path != root && path.path.startsWith(root.path + File.separator)
    }

    /**
     * Moves the file at [from] to [to], both inside [root], and makes the folders of [to].
     *
     * @return Whether the file moved. It doesn't when there is no file at [from], or something is at [to] already.
     * @throws IllegalArgumentException If a place is outside [root].
     */
    fun move(root: File, from: String, to: String): Boolean {
        val source = File(from)
        val target = File(to)
        require(isInside(root, source) && isInside(root, target)) {
            "Files move only inside the app's own files"
        }
        if (!source.isFile || target.exists()) return false

        target.parentFile?.mkdirs()
        return source.renameTo(target)
    }
}
