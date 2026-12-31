package app.duskcord.xposed.phoenix.js

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** What Duskcord remembers of Phoenix's theme from one start to the next. */
class ThemeMemoryTest {
    private val directory = createTempDirectory("theme-memory").toFile()
    private val file = File(directory, "phoenix/theme")

    @AfterTest
    fun cleanUp() {
        directory.deleteRecursively()
    }

    @Test
    fun `knows nothing on the first start`() {
        val memory = ThemeMemory(file)
        assertFalse(memory.light)
        assertNull(memory.base)
    }

    @Test
    fun `keeps the theme of Discord for the next start`() {
        ThemeMemory(file).setBase("midnight")
        val next = ThemeMemory(file)
        assertEquals("midnight", next.base)
        assertFalse(next.light)

        next.setBase("light")
        val third = ThemeMemory(file)
        assertEquals("light", third.base)
        assertTrue(third.light)
    }

    @Test
    fun `forgets the theme when Phoenix turns light or dark without saying which theme it is`() {
        val memory = ThemeMemory(file)
        memory.setBase("midnight")
        memory.set(light = true)
        assertNull(memory.base)
        assertNull(ThemeMemory(file).base)
        assertTrue(ThemeMemory(file).light)

        // A theme that fits what Phoenix shows stays
        memory.setBase("dark")
        memory.set(light = false)
        assertEquals("dark", memory.base)
        assertEquals("dark", ThemeMemory(file).base)
    }

    @Test
    fun `takes only the names of Discord's themes`() {
        val memory = ThemeMemory(file)
        memory.setBase("purple")
        assertNull(memory.base)

        File(file.path + "-base").apply {
            parentFile.mkdirs()
            writeText("../purple")
        }
        assertNull(ThemeMemory(file).base)
    }
}
