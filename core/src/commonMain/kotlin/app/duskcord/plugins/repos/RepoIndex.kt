package app.duskcord.plugins.repos

import app.duskcord.core.Logger
import app.duskcord.core.DuskcordJson
import app.duskcord.plugins.Version
import app.duskcord.plugins.VersionRange
import app.duskcord.plugins.external.ExternalDependency
import app.duskcord.plugins.external.requireValidPluginId
import app.duskcord.plugins.external.validatedPluginIcon
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** The supported repository index format version. */
const val REPO_INDEX_FORMAT = 1

// The URL is its identity.
@Serializable
data class RepoIndex(
    /** Only [REPO_INDEX_FORMAT] is accepted. */
    val format: Int,
    val name: String,
    val description: String = "",
    /** A Discord asset name or a `data:` URL. */
    val icon: String? = null,
    /** Plugins keyed by plugin ID. */
    val plugins: Map<String, RepoPlugin> = emptyMap(),
    /**
     * Themes keyed by theme ID, each an object with the theme itself under `theme`, and optionally the `url` of its
     * file and the date it was `updated`.
     *
     * Duskcord's JavaScript reads the themes, see `bundle/src/themes/parse.ts`. Here they are only sanitized, see
     * [parseRepoIndex]. Apps from before themes in repositories ignore them.
     */
    @Serializable(with = LenientObjectMapSerializer::class)
    val themes: Map<String, JsonObject> = emptyMap(),
)

@Serializable
data class RepoPlugin(
    val name: String,
    val description: String = "",
    val author: String = "",
    val contributors: List<String> = emptyList(),
    /** A Discord asset name or a `data:` URL. */
    val icon: String? = null,
    /**
     * Channel pointers (e.g. `latest`, `testing`), each naming a key of [versions].
     *
     * `latest` is the default install/update channel.
     */
    val channels: Map<String, String> = emptyMap(),
    /** Published versions keyed by their exact version string. */
    val versions: Map<String, RepoVersion> = emptyMap(),
    /** Words that sort the plugin in the store, such as `chat`. Up to [MAX_REPO_TAGS], see [REPO_TAG_REGEX]. */
    @Serializable(with = LenientTextListSerializer::class)
    val tags: List<String> = emptyList(),
    /**
     * Pictures of the plugin: up to [MAX_REPO_SCREENSHOTS] https URLs of image files inside the repository's own
     * folder (see [repoFolderOf]), so showing them asks no other place.
     */
    @Serializable(with = LenientTextListSerializer::class)
    val screenshots: List<String> = emptyList(),
    /** When the plugin last changed, as an ISO 8601 date such as `2026-12-26`, or a full time. */
    @Serializable(with = LenientTextSerializer::class)
    val updated: String? = null,
)

/** A published plugin version. */
@Serializable
data class RepoVersion(
    /** Absolute URL of the plugin ZIP artifact. */
    val url: String,
    /** Lowercase hex SHA-256 digest of the artifact. */
    val sha256: String,
    /** Artifact size in bytes. */
    val size: Long,
    /**
     * The version's dependencies as they appear in its manifest.
     *
     * Used for client-side resolution before download.
     * Any mismatch between the index and the artifact's manifest aborts the install.
     */
    val dependencies: Map<String, ExternalDependency> = emptyMap(),
)

/** The default channel used for installs and update checks. */
const val REPO_CHANNEL_LATEST = "latest"

/** Most tags of a plugin. */
const val MAX_REPO_TAGS = 8

/** Most pictures of a plugin. */
const val MAX_REPO_SCREENSHOTS = 4

/** Most themes of a repository. */
const val MAX_REPO_THEMES = 500

/**
 * Most characters of one theme entry as JSON: a theme of up to 150 000, as `MaxThemeLength` in
 * `bundle/src/themes/parse.ts` counts it, with its address and date.
 */
const val MAX_REPO_THEME_LENGTH = 160_000

/** Most characters of all theme entries of a repository together, as JSON. */
const val MAX_REPO_THEMES_LENGTH = 5_000_000

/**
 * Most levels of objects and lists inside each other in an index, about six times what a real one has. The JSON
 * reader goes one call deeper for each level of lists inside lists, so a far deeper index would overflow the stack.
 */
const val MAX_REPO_INDEX_DEPTH = 64

/** A tag: lowercase letters, numbers, and dashes, as for themes. */
val REPO_TAG_REGEX = Regex("^[a-z0-9][a-z0-9-]{0,23}$")

/** The ID of a theme, as `bundle/src/themes/parse.ts` takes it. */
private val THEME_ID_REGEX = Regex("^[a-z0-9]+(-[a-z0-9]+)*$")
private const val MAX_THEME_ID_LENGTH = 40

private val ISO_DATE_REGEX = Regex(
    "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,9})?)?(Z|[+-]\\d{2}:\\d{2})?)?$"
)
private val IMAGE_FILE_REGEX = Regex("\\.(png|jpe?g|webp|gif)$", RegexOption.IGNORE_CASE)
private val FOLDER_REGEX = Regex("^https://[^/?#\\s]+/(?:[^?#\\s]*/)?")
private const val MAX_URL_LENGTH = 2048

private val SHA256_HEX_REGEX = Regex("^[0-9a-f]{64}$")

private fun isAbsoluteHttpUrl(url: String) = url.startsWith("https://") || url.startsWith("http://")

/**
 * The folder of a repository's index, where its own files are, such as the release that holds the index. Only
 * https repositories have one. The same as `folderOf` in `bundle/src/plugin-cards/links.ts`.
 */
fun repoFolderOf(repoUrl: String): String? = FOLDER_REGEX.find(repoUrl)?.value

/** Whether [url] is a file inside [folder] (see [repoFolderOf]), and neither the folder itself nor a way out of it. */
fun isInRepoFolder(url: String, folder: String): Boolean {
    if (url.length > MAX_URL_LENGTH || !url.startsWith(folder)) return false

    val path = url.substring(folder.length)
    if (path.isEmpty() || path.any { it == '?' || it == '#' || it == '\\' || it.isWhitespace() }) return false
    // Encoded dots climb out of the folder too, once something decodes them
    if (path.contains("%2e", ignoreCase = true)) return false
    return path.split('/').none { it.isEmpty() || it == "." || it == ".." }
}

/** Whether [value] is an ISO 8601 date, such as `2026-12-26`, or a full time. */
fun isRepoDate(value: String) = ISO_DATE_REGEX.matches(value)

/** Whether objects and lists in [json] go deeper than [maxDepth]. Brackets inside texts are no levels. */
internal fun isNestedDeeperThan(json: String, maxDepth: Int): Boolean {
    var depth = 0
    var inText = false
    var escaped = false
    for (char in json) {
        if (inText) {
            when {
                escaped -> escaped = false
                char == '\\' -> escaped = true
                char == '"' -> inText = false
            }
        } else {
            when (char) {
                '"' -> inText = true
                '{', '[' -> if (++depth > maxDepth) return true
                '}', ']' -> depth--
            }
        }
    }
    return false
}

/**
 * Parses and sanitizes a repository index document.
 *
 * Throws on unparseable JSON, JSON nested more than [MAX_REPO_INDEX_DEPTH] deep, an unsupported [RepoIndex.format],
 * with these extra rules:
 * - Icons that aren't asset names or data URLs are stripped (see [validatedPluginIcon]).
 * - Structurally invalid versions (bad version format, non-absolute [RepoVersion.url], malformed [RepoVersion.sha256],
 *   non-positive size, invalid dependency IDs/ranges) are dropped with a warning.
 * - Channel pointers naming a missing/dropped version are dropped with a warning.
 * - Plugins with an invalid ID or no remaining versions are dropped with a warning.
 * - Tags that aren't [REPO_TAG_REGEX], screenshots that aren't image files inside the repository's folder, and dates
 *   that aren't ISO 8601 are dropped with a warning, as are those past [MAX_REPO_TAGS] and [MAX_REPO_SCREENSHOTS].
 * - Theme entries with an invalid ID, no theme object with that ID, or past the limits are dropped with a warning.
 *   A theme's `url` has to be a JSON file inside the repository's folder.
 */
fun parseRepoIndex(json: String, repoUrl: String, log: Logger): RepoIndex {
    require(!isNestedDeeperThan(json, MAX_REPO_INDEX_DEPTH)) {
        "Repository '$repoUrl' has objects or lists more than $MAX_REPO_INDEX_DEPTH deep in its index"
    }
    val raw = DuskcordJson.decodeFromString<RepoIndex>(json)
    require(raw.format == REPO_INDEX_FORMAT) {
        "Repository '$repoUrl' has unsupported index format ${raw.format} (supported: $REPO_INDEX_FORMAT)"
    }

    fun warn(message: String) = log.w("Repository '$repoUrl': $message")

    val folder = repoFolderOf(repoUrl)

    val plugins = buildMap {
        for ((id, plugin) in raw.plugins) {
            try {
                requireValidPluginId(id)
            } catch (e: IllegalArgumentException) {
                warn("dropped plugin entry '$id': ${e.message}")
                continue
            }

            val versions = buildMap {
                for ((versionKey, version) in plugin.versions) {
                    val problem = validateRepoVersion(versionKey, version)
                    if (problem != null) {
                        warn("dropped version '$id@$versionKey': $problem")
                        continue
                    }
                    put(versionKey, version)
                }
            }
            if (versions.isEmpty()) {
                warn("dropped plugin entry '$id': no valid versions")
                continue
            }

            val channels = buildMap {
                for ((channel, target) in plugin.channels) {
                    if (target !in versions) {
                        warn("dropped channel '$id/$channel': it points to missing version '$target'")
                        continue
                    }
                    put(channel, target)
                }
            }

            put(
                id,
                plugin.copy(
                    icon = plugin.icon?.let(::validatedPluginIcon),
                    channels = channels,
                    versions = versions,
                    tags = sanitizeTags(plugin.tags) { warn("dropped tag '$it' of '$id'") },
                    screenshots = sanitizeScreenshots(plugin.screenshots, folder) {
                        warn("dropped screenshot of '$id': $it")
                    },
                    updated = plugin.updated?.takeIf {
                        isRepoDate(it).also { valid -> if (!valid) warn("dropped date of '$id': '$it'") }
                    },
                )
            )
        }
    }

    return raw.copy(
        icon = raw.icon?.let(::validatedPluginIcon),
        plugins = plugins,
        themes = sanitizeThemes(raw.themes, folder, ::warn),
    )
}

private fun sanitizeTags(tags: List<String>, onDropped: (String) -> Unit): List<String> = buildList {
    for (tag in tags) {
        if (!REPO_TAG_REGEX.matches(tag) || size >= MAX_REPO_TAGS) onDropped(tag)
        else if (tag !in this) add(tag)
    }
}

private fun sanitizeScreenshots(urls: List<String>, folder: String?, onDropped: (String) -> Unit) = buildList {
    for (url in urls) when {
        folder == null || !isInRepoFolder(url, folder) -> onDropped("'$url' is not a file of the repository")
        !IMAGE_FILE_REGEX.containsMatchIn(url) -> onDropped("'$url' is no PNG, JPEG, WebP, or GIF file")
        size >= MAX_REPO_SCREENSHOTS -> onDropped("more than $MAX_REPO_SCREENSHOTS")
        url !in this -> add(url)
    }
}

/**
 * Keeps each theme entry with only what Duskcord reads: the theme, which has to be an object with the entry's ID,
 * the `url` of its file inside the repository's folder, and the date it was `updated`.
 */
private fun sanitizeThemes(
    themes: Map<String, JsonObject>,
    folder: String?,
    warn: (String) -> Unit,
): Map<String, JsonObject> {
    var length = 0
    return buildMap {
        for ((id, entry) in themes) {
            if (id.length > MAX_THEME_ID_LENGTH || !THEME_ID_REGEX.matches(id)) {
                warn("dropped theme entry '$id': invalid ID")
                continue
            }
            if (size >= MAX_REPO_THEMES) {
                warn("dropped theme entry '$id': more than $MAX_REPO_THEMES themes")
                continue
            }

            val theme = entry["theme"] as? JsonObject
            if (theme == null || (theme["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content != id) {
                warn("dropped theme entry '$id': its \"theme\" has to be an object with the ID '$id'")
                continue
            }

            val url = (entry["url"] as? JsonPrimitive)?.takeIf { it.isString }?.content
            val updated = (entry["updated"] as? JsonPrimitive)?.takeIf { it.isString }?.content
            val sanitized = JsonObject(buildMap<String, JsonElement> {
                put("theme", theme)
                if (url != null) {
                    if (folder != null && isInRepoFolder(url, folder) && url.endsWith(".json")) put("url", JsonPrimitive(url))
                    else warn("dropped the file of theme '$id': '$url' is not a JSON file of the repository")
                }
                if (updated != null) {
                    if (isRepoDate(updated)) put("updated", JsonPrimitive(updated))
                    else warn("dropped the date of theme '$id': '$updated'")
                }
            })

            val entryLength = sanitized.toString().length
            if (entryLength > MAX_REPO_THEME_LENGTH) {
                warn("dropped theme entry '$id': longer than $MAX_REPO_THEME_LENGTH characters")
                continue
            }
            if (length + entryLength > MAX_REPO_THEMES_LENGTH) {
                warn("dropped theme entry '$id': the themes are longer than $MAX_REPO_THEMES_LENGTH characters together")
                continue
            }

            length += entryLength
            put(id, sanitized)
        }
    }
}

/** Returns a human-readable problem description, or `null` if the version entry is valid. */
private fun validateRepoVersion(versionKey: String, version: RepoVersion): String? {
    try {
        Version.parse(versionKey)
    } catch (e: IllegalArgumentException) {
        return "invalid version string: ${e.message}"
    }
    if (!isAbsoluteHttpUrl(version.url)) return "url must be absolute: '${version.url}'"
    if (!SHA256_HEX_REGEX.matches(version.sha256)) return "malformed sha256 digest"
    if (version.size <= 0) return "non-positive size"
    for ((depId, dep) in version.dependencies) {
        try {
            requireValidPluginId(depId)
            dep.version?.let(VersionRange::parse)
        } catch (e: IllegalArgumentException) {
            return "invalid dependency '$depId': ${e.message}"
        }
    }
    return null
}
