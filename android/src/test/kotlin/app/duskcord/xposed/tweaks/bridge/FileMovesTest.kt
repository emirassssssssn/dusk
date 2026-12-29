package app.duskcord.xposed.tweaks.bridge

import java.io.File
import java.nio.file.Files
import kotlin.test.*

class FileMovesTest {
    private val top: File = Files.createTempDirectory("moves").toFile()
    private val root = File(top, "files").also { it.mkdirs() }

    @AfterTest
    fun cleanUp() {
        top.deleteRecursively()
    }

    private fun fileAt(path: String, text: String = "data") =
        File(root, path).also {
            it.parentFile!!.mkdirs()
            it.writeText(text)
        }

    @Test
    fun `a file moves into new folders`() {
        val source = fileAt("1b4e28ba-2fa1-11d2-883f-0016d3cca427/song one.mp3", "tune")
        val target = File(root, "duskcord/plugins/a.b/files/1b4e28ba-2fa1-11d2-883f-0016d3cca427/song one.mp3")

        assertTrue(FileMoves.move(root, source.path, target.path))
        assertFalse(source.exists())
        assertEquals("tune", target.readText())
    }

    @Test
    fun `places outside the app's files are refused`() {
        val inside = fileAt("x/a.txt")
        val outside = File(top, "other/a.txt").also {
            it.parentFile!!.mkdirs()
            it.writeText("mine")
        }

        assertFailsWith<IllegalArgumentException> {
            FileMoves.move(root, outside.path, File(root, "y/a.txt").path)
        }
        assertFailsWith<IllegalArgumentException> {
            FileMoves.move(root, inside.path, outside.path + "2")
        }
        // A path that leads up and out with `..`
        assertFailsWith<IllegalArgumentException> {
            FileMoves.move(root, inside.path, File(root, "y/../../escape.txt").path)
        }
        // The root itself is not inside it
        assertFailsWith<IllegalArgumentException> {
            FileMoves.move(root, inside.path, root.path)
        }

        assertEquals("data", inside.readText())
        assertEquals("mine", outside.readText())
        assertFalse(File(top, "escape.txt").exists())
    }

    @Test
    fun `nothing moves without a file, or onto something`() {
        val folder = File(root, "folder").also { it.mkdirs() }
        assertFalse(FileMoves.move(root, File(root, "missing.txt").path, File(root, "new.txt").path))
        assertFalse(FileMoves.move(root, folder.path, File(root, "new").path))
        assertTrue(folder.isDirectory)

        val source = fileAt("a.txt", "one")
        val target = fileAt("b.txt", "two")
        assertFalse(FileMoves.move(root, source.path, target.path))
        assertEquals("one", source.readText())
        assertEquals("two", target.readText())
    }

    @Test
    fun `inside means below the folder, not next to it`() {
        assertTrue(FileMoves.isInside(root, File(root, "a/b")))
        assertFalse(FileMoves.isInside(root, root))
        assertFalse(FileMoves.isInside(root, File(top, "files-other/a")))
        assertFalse(FileMoves.isInside(root, File(root, "a/../../files-other")))
    }
}
