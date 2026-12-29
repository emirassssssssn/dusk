package app.duskcord.xposed.updates

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ReleasesTest {
    @Test
    fun `asks the repository that the build names`() {
        val file = "https://github.com/duskcord/duskcord/releases/latest/download/update.json"
        assertEquals(file, updateFileUrl("https://github.com/duskcord/duskcord"))
        assertEquals(file, updateFileUrl("https://github.com/duskcord/duskcord//"))
        assertTrue(isUpdateFileUrl(file))
        val page = "https://github.com/duskcord/duskcord/releases/latest"
        assertEquals(page, releasesPageUrl("https://github.com/duskcord/duskcord/"))
        assertEquals(
            "https://github.com/some-one/a.fork_2/releases/latest/download/update.json",
            updateFileUrl("https://github.com/some-one/a.fork_2"),
        )
    }

    @Test
    fun `a build without a repository on GitHub has no place to ask`() {
        val addresses = listOf(
            null, "", "https://example.com/duskcord/duskcord", "http://github.com/duskcord/duskcord",
            "https://github.com/duskcord", "https://github.com/duskcord/duskcord/releases", "https://github.com/-a/b",
            "https://github.com/duskcord/.", "https://github.com/duskcord/..", "https://github.com/a/b c",
        )
        for (address in addresses) {
            assertNull(updateFileUrl(address), address)
            assertNull(releasesPageUrl(address), address)
        }
    }
}
