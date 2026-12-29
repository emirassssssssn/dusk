package app.duskcord.plugins.repos

import app.duskcord.core.logger
import kotlin.test.*

private val log = logger("test")

private const val REPO_URL = "https://example.test/plugins"

private const val SHA = "0000000000000000000000000000000000000000000000000000000000000000"

/** An index with a single plugin `a.b` whose only version `1.0.0` is built from [version]. */
private fun index(version: String, icon: String? = null) = """
    {
      "format": $REPO_INDEX_FORMAT,
      "name": "Test Repo",
      ${icon?.let { "\"icon\": \"$it\"," } ?: ""}
      "plugins": {
        "a.b": {
          "name": "A",
          "channels": { "latest": "1.0.0" },
          "versions": { "1.0.0": $version }
        }
      }
    }
""".trimIndent()

private fun version(url: String, sha256: String = SHA, size: Long = 1) =
    """{ "url": "$url", "sha256": "$sha256", "size": $size }"""

class RepoIndexTest {
    @Test
    fun `rejects an unsupported index format`() {
        val json = """{ "format": ${REPO_INDEX_FORMAT + 1}, "name": "Test Repo" }"""

        assertFailsWith<IllegalArgumentException> { parseRepoIndex(json, REPO_URL, log) }
    }

    @Test
    fun `keeps absolute http urls`() {
        val parsed = parseRepoIndex(index(version("https://example.test/a.zip")), REPO_URL, log)

        assertEquals(setOf("1.0.0"), parsed.plugins.getValue("a.b").versions.keys)
    }

    @Test
    fun `drops javascript and file urls, and everything else that isn't absolute`() {
        for (url in listOf(
            "javascript:alert(1)",
            "file:///etc/passwd",
            "ftp://example.test/a.zip",
            "/a.zip",
            "a.zip"
        )) {
            val parsed = parseRepoIndex(index(version(url)), REPO_URL, log)

            assertTrue(parsed.plugins.isEmpty(), "expected '$url' to be dropped")
        }
    }

    @Test
    fun `drops malformed digests and non-positive sizes`() {
        val badSha = index(version("https://example.test/a.zip", sha256 = "nope"))
        val badSize = index(version("https://example.test/a.zip", size = 0))

        assertTrue(parseRepoIndex(badSha, REPO_URL, log).plugins.isEmpty())
        assertTrue(parseRepoIndex(badSize, REPO_URL, log).plugins.isEmpty())
    }

    @Test
    fun `channels pointing at a dropped version go with it`() {
        val json = """
            {
              "format": $REPO_INDEX_FORMAT,
              "name": "Test Repo",
              "plugins": {
                "a.b": {
                  "name": "A",
                  "channels": { "latest": "1.0.0", "testing": "2.0.0" },
                  "versions": {
                    "1.0.0": ${version("https://example.test/a.zip")},
                    "2.0.0": ${version("javascript:alert(1)")}
                  }
                }
              }
            }
        """.trimIndent()

        val plugin = parseRepoIndex(json, REPO_URL, log).plugins.getValue("a.b")

        assertEquals(mapOf(REPO_CHANNEL_LATEST to "1.0.0"), plugin.channels)
        assertEquals(setOf("1.0.0"), plugin.versions.keys)
    }

    @Test
    fun `icons are asset names or data urls, never fetchable`() {
        val asset = parseRepoIndex(index(version("https://example.test/a.zip"), icon = "ic_asset"), REPO_URL, log)
        val remote = parseRepoIndex(
            index(version("https://example.test/a.zip"), icon = "https://example.test/icon.png"),
            REPO_URL,
            log,
        )

        assertEquals("ic_asset", asset.icon)
        assertNull(remote.icon)
    }

    @Test
    fun `tags stay when they are words, up to their limit`() {
        val tags = (listOf("chat", "Chat", "two words", "chat", "-dash", "a".repeat(25)) +
            (1..10).map { "t$it" }).joinToString { "\"$it\"" }
        val plugin = parseRepoIndex(pluginWith("\"tags\": [$tags]"), RELEASE_URL, log).plugins.getValue("a.b")

        assertEquals(listOf("chat") + (1..7).map { "t$it" }, plugin.tags)
    }

    @Test
    fun `screenshots are image files of the repository itself`() {
        val folder = "https://example.test/releases/download/plugins/"
        val urls = listOf(
            "${folder}a.png",
            "${folder}b.JPG",
            "${folder}a.png",
            "${folder}c.svg",
            "${folder}../escape.png",
            "${folder}%2e%2e/escape.png",
            "${folder}d.png?size=1",
            "${folder}sub//e.png",
            "https://elsewhere.test/f.png",
            "http://example.test/releases/download/plugins/g.png",
            "${folder}h.webp",
            "${folder}i.gif",
            "${folder}j.jpeg",
        ).joinToString { "\"$it\"" }
        val plugin = parseRepoIndex(pluginWith("\"screenshots\": [$urls]"), RELEASE_URL, log).plugins.getValue("a.b")

        assertEquals(listOf("${folder}a.png", "${folder}b.JPG", "${folder}h.webp", "${folder}i.gif"), plugin.screenshots)
    }

    @Test
    fun `a repository without https has no screenshots`() {
        val plain = "http://example.test/plugins/index.json"
        val json = pluginWith("\"screenshots\": [\"http://example.test/plugins/a.png\"]")

        assertEquals(emptyList(), parseRepoIndex(json, plain, log).plugins.getValue("a.b").screenshots)
    }

    @Test
    fun `dates are ISO 8601`() {
        fun updated(value: String) =
            parseRepoIndex(pluginWith("\"updated\": $value"), RELEASE_URL, log).plugins.getValue("a.b").updated

        assertEquals("2026-12-26", updated("\"2026-12-26\""))
        assertEquals("2026-12-26T10:20:30Z", updated("\"2026-12-26T10:20:30Z\""))
        assertEquals("2026-12-26T10:20:30.5+03:00", updated("\"2026-12-26T10:20:30.5+03:00\""))
        assertNull(updated("\"yesterday\""))
        assertNull(updated("\"26.12.2026\""))
        assertNull(updated("20261226"))
        assertNull(updated("null"))
    }

    @Test
    fun `new fields of the wrong type are left out, and the rest still reads`() {
        val json = """
            {
              "format": $REPO_INDEX_FORMAT,
              "name": "Test Repo",
              "plugins": {
                "a.b": {
                  "name": "A",
                  "tags": "chat",
                  "screenshots": { "a": 1 },
                  "updated": 5,
                  "channels": { "latest": "1.0.0" },
                  "versions": { "1.0.0": ${version("https://example.test/a.zip")} }
                }
              },
              "themes": ["not", "an", "object"]
            }
        """.trimIndent()

        val parsed = parseRepoIndex(json, RELEASE_URL, log)
        val plugin = parsed.plugins.getValue("a.b")

        assertEquals(emptyList(), plugin.tags)
        assertEquals(emptyList(), plugin.screenshots)
        assertNull(plugin.updated)
        assertEquals(emptyMap(), parsed.themes)
    }

    @Test
    fun `themes keep only what Duskcord reads`() {
        val folder = "https://example.test/releases/download/plugins/"
        val parsed = parseRepoIndex(
            themesWith(
                """
                "ember": {
                  "theme": { "id": "ember", "name": "Ember", "palette": { "accent": "#c9803a" } },
                  "url": "${folder}ember.json",
                  "updated": "2026-12-26",
                  "extra": true
                },
                "elsewhere": { "theme": { "id": "elsewhere" }, "url": "https://elsewhere.test/a.json", "updated": "soon" },
                "not-json": { "theme": { "id": "not-json" }, "url": "${folder}not-json.png" },
                "Capitals": { "theme": { "id": "Capitals" } },
                "-dash": { "theme": { "id": "-dash" } },
                "other-id": { "theme": { "id": "ember" } },
                "no-theme": { "url": "${folder}no-theme.json" },
                "a-text": { "theme": "{}" },
                "not-an-object": 5
                """.trimIndent()
            ),
            RELEASE_URL,
            log,
        )

        assertEquals(setOf("ember", "elsewhere", "not-json"), parsed.themes.keys)
        assertEquals(
            """{"theme":{"id":"ember","name":"Ember","palette":{"accent":"#c9803a"}},"url":"${folder}ember.json","updated":"2026-12-26"}""",
            parsed.themes.getValue("ember").toString(),
        )
        assertEquals("""{"theme":{"id":"elsewhere"}}""", parsed.themes.getValue("elsewhere").toString())
        assertEquals("""{"theme":{"id":"not-json"}}""", parsed.themes.getValue("not-json").toString())
    }

    @Test
    fun `themes stay inside their limits`() {
        val many = (1..MAX_REPO_THEMES + 5).joinToString { "\"t$it\": { \"theme\": { \"id\": \"t$it\" } }" }
        assertEquals(MAX_REPO_THEMES, parseRepoIndex(themesWith(many), RELEASE_URL, log).themes.size)

        val long = "x".repeat(MAX_REPO_THEME_LENGTH)
        val tooLong = parseRepoIndex(
            themesWith(""""long": { "theme": { "id": "long", "styles": "$long" } }, "short": { "theme": { "id": "short" } }"""),
            RELEASE_URL,
            log,
        )
        assertEquals(setOf("short"), tooLong.themes.keys)

        // Together, the first ones that fit stay
        val big = "x".repeat(MAX_REPO_THEME_LENGTH - 100)
        val count = MAX_REPO_THEMES_LENGTH / MAX_REPO_THEME_LENGTH + 2
        val together = (1..count).joinToString { "\"b$it\": { \"theme\": { \"id\": \"b$it\", \"styles\": \"$big\" } }" }
        val kept = parseRepoIndex(themesWith(together), RELEASE_URL, log).themes
        assertTrue(kept.size in 1 until count, "expected some of the $count themes to be left out, kept ${kept.size}")
        assertEquals((1..kept.size).map { "b$it" }, kept.keys.toList())
        assertTrue(kept.values.sumOf { it.toString().length } <= MAX_REPO_THEMES_LENGTH)
    }

    @Test
    fun `an index nested too deep is refused before it is read`() {
        fun nested(levels: Int) = "[".repeat(levels) + "]".repeat(levels)
        fun withExtra(extra: String) =
            themesWith(""""ember": { "theme": { "id": "ember", "extra": $extra } }""")

        // So deep that reading it would overflow the stack
        val error = assertFailsWith<IllegalArgumentException> {
            parseRepoIndex(withExtra(nested(100_000)), RELEASE_URL, log)
        }
        assertTrue(error.message!!.contains("$MAX_REPO_INDEX_DEPTH deep"), error.message)

        // The index, its themes, the entry and the theme are 4 levels
        val atLimit = parseRepoIndex(withExtra(nested(MAX_REPO_INDEX_DEPTH - 4)), RELEASE_URL, log)
        assertEquals(setOf("ember"), atLimit.themes.keys)
        assertFailsWith<IllegalArgumentException> {
            parseRepoIndex(withExtra(nested(MAX_REPO_INDEX_DEPTH - 3)), RELEASE_URL, log)
        }

        // Brackets inside texts, also after an escaped quote, are no levels
        val text = "\\\"" + "[".repeat(MAX_REPO_INDEX_DEPTH * 2)
        val withText = parseRepoIndex(withExtra("\"$text\""), RELEASE_URL, log)
        assertEquals(setOf("ember"), withText.themes.keys)
    }

    @Test
    fun `the folder of a repository`() {
        assertEquals("https://example.test/releases/download/plugins/", repoFolderOf(RELEASE_URL))
        assertEquals("https://example.test/", repoFolderOf("https://example.test/index.json"))
        assertEquals("https://example.test/repo/", repoFolderOf("https://example.test/repo/"))
        assertNull(repoFolderOf("http://example.test/repo/index.json"))
        assertNull(repoFolderOf("https:///index.json"))

        val folder = "https://example.test/repo/"
        assertTrue(isInRepoFolder("${folder}a.png", folder))
        assertTrue(isInRepoFolder("${folder}sub/a.png", folder))
        assertFalse(isInRepoFolder(folder, folder))
        assertFalse(isInRepoFolder("${folder}./a.png", folder))
        assertFalse(isInRepoFolder("${folder}sub/../../a.png", folder))
        assertFalse(isInRepoFolder("${folder}%2E%2E/a.png", folder))
        assertFalse(isInRepoFolder("${folder}a\\b.png", folder))
        assertFalse(isInRepoFolder("${folder}a b.png", folder))
        assertFalse(isInRepoFolder("${folder}a.png#x", folder))
        assertFalse(isInRepoFolder("https://example.test/repository/a.png", folder))
        assertFalse(isInRepoFolder(folder + "a".repeat(2048) + ".png", folder))
    }
}

/** The URL of an index in the folder of a release, as the Plugins workflow publishes it. */
private const val RELEASE_URL = "https://example.test/releases/download/plugins/index.json"

/** An index with a plugin `a.b` that has the given extra [fields]. */
private fun pluginWith(fields: String) = """
    {
      "format": $REPO_INDEX_FORMAT,
      "name": "Test Repo",
      "plugins": {
        "a.b": {
          "name": "A",
          $fields,
          "channels": { "latest": "1.0.0" },
          "versions": { "1.0.0": ${version("https://example.test/a.zip")} }
        }
      }
    }
""".trimIndent()

/** An index with the given [entries] of themes, and no plugins. */
private fun themesWith(entries: String) = """
    { "format": $REPO_INDEX_FORMAT, "name": "Test Repo", "themes": { $entries } }
"""
