package app.duskcord.xposed.updates

import app.duskcord.xposed.DuskcordJson
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/*
 * Releases of Duskcord and the update check's state, for the pages in Phoenix. The bundle does the same for the other
 * client in `bundle/src/updates/release.ts` and `state.ts`, and both read and write the same `updates.json`.
 */

/** A version as Android has it. The code grows with every release. */
internal data class VersionInfo(val versionName: String, val versionCode: Long)

/** What changed in a release, by group: `new`, `improved` and `fixed`. */
internal typealias Changes = Map<String, List<String>>

/** The groups of changes, in the order the pages show them. */
internal val CHANGE_GROUPS = listOf("new", "improved", "fixed")

/** The newest release, as its `update.json` says. */
internal data class ReleaseInfo(
    val version: VersionInfo,
    val date: String? = null,
    /** Changes by language code. English is always there. */
    val changes: Map<String, Changes>? = null,
    val launcher: VersionInfo? = null,
    val discord: VersionInfo? = null,
)

/** A release of the changelog that comes with Duskcord. */
internal data class ChangelogEntry(val version: String, val date: String, val changes: Map<String, Changes>)

/** What the update check remembers between starts, in `files/duskcord/updates.json`. */
internal data class UpdatesState(
    val checkedAt: Long? = null,
    /** The newest release at [checkedAt]. Null if the repository had none, or if no check got an answer yet. */
    val latest: ReleaseInfo? = null,
    val notified: String? = null,
    val seen: String? = null,
)

private const val RELEASE_FORMAT = 1
private const val MAX_CHANGE_ITEMS = 30
private const val MAX_CHANGE_LENGTH = 500
private const val MAX_NAME_LENGTH = 40
private val DATE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
private val LANGUAGE = Regex("^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$")
private val VERSION = Regex("^\\d{1,9}(\\.\\d{1,9}){0,3}$")

/** The numbers of a version like `1.15.0`, or null for any other text. */
internal fun parseVersion(name: String): List<Long>? =
    if (VERSION.matches(name)) name.split('.').map(String::toLong) else null

/** Negative if [a] is older than [b], positive if it is newer, zero if they are the same. */
internal fun compareVersions(a: String, b: String): Int {
    val first = parseVersion(a)
    val second = parseVersion(b)
    if (first == null || second == null) return a.compareTo(b).coerceIn(-1, 1)
    for (i in 0 until maxOf(first.size, second.size)) {
        val diff = (first.getOrNull(i) ?: 0).compareTo(second.getOrNull(i) ?: 0)
        if (diff != 0) return diff
    }
    return 0
}

/** The code that Duskcord's build gives a version name: `1.15.0` is `11500`. */
internal fun versionCodeOf(name: String): Long? {
    val parts = parseVersion(name)?.takeIf { it.size == 3 } ?: return null
    val (major, minor, patch) = parts
    if (minor > 99 || patch > 99) return null
    return major * 10000 + minor * 100 + patch
}

/** Whether [release] is newer than the [installed] version. */
internal fun isNewerRelease(release: VersionInfo, installed: String): Boolean {
    val code = versionCodeOf(installed)
    return if (code != null) release.versionCode > code else compareVersions(release.versionName, installed) > 0
}

/** The newest release if it is newer than the [installed] version. */
internal fun UpdatesState.availableUpdate(installed: String): ReleaseInfo? =
    latest?.takeIf { isNewerRelease(it.version, installed) }

/** Whether the [installed] version is newer than the newest release, as a test build is. */
internal fun UpdatesState.isTestBuild(installed: String): Boolean {
    val latest = latest ?: return false
    val code = versionCodeOf(installed)
    if (code != null) return code > latest.version.versionCode
    if (parseVersion(installed) == null || parseVersion(latest.version.versionName) == null) return false
    return compareVersions(installed, latest.version.versionName) > 0
}

/** The changes in [language], or in English where that language has none. */
internal fun Map<String, Changes>?.changesIn(language: String): Changes? = this?.get(language) ?: this?.get("en")

internal fun Changes.count() = CHANGE_GROUPS.sumOf { this[it]?.size ?: 0 }

private fun readText(value: JsonElement?, max: Int): String? {
    val text = (value as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim() ?: return null
    return text.takeIf { it.isNotEmpty() && it.length <= max }
}

private fun readVersion(value: JsonElement?): VersionInfo? {
    val data = value as? JsonObject ?: return null
    val name = readText(data["versionName"], MAX_NAME_LENGTH) ?: return null
    val code = (data["versionCode"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull ?: return null
    return if (code > 0) VersionInfo(name, code) else null
}

/** Keeps the sentences of [value] that are plain texts. Null if none is left. */
internal fun readChanges(value: JsonElement?): Changes? {
    val data = value as? JsonObject ?: return null
    val changes = LinkedHashMap<String, List<String>>()
    for (group in CHANGE_GROUPS) {
        val items = data[group] as? JsonArray ?: continue
        val texts = items.mapNotNull { readText(it, MAX_CHANGE_LENGTH) }.take(MAX_CHANGE_ITEMS)
        if (texts.isNotEmpty()) changes[group] = texts
    }
    return changes.takeIf { it.isNotEmpty() }
}

private fun readChangesByLanguage(value: JsonElement?): Map<String, Changes>? {
    val data = value as? JsonObject ?: return null
    val all = LinkedHashMap<String, Changes>()
    for ((language, given) in data) {
        if (!LANGUAGE.matches(language)) continue
        readChanges(given)?.let { all[language] = it }
    }
    return all.takeIf { "en" in it }
}

/** What [value] says about a release. Null if it names no version. */
internal fun readRelease(value: JsonElement?): ReleaseInfo? {
    val version = readVersion(value) ?: return null
    val data = value as JsonObject
    return ReleaseInfo(
        version = version,
        date = readText(data["date"], 10)?.takeIf(DATE::matches),
        changes = readChangesByLanguage(data["changes"]),
        launcher = readVersion(data["launcher"]),
        discord = readVersion(data["discord"]),
    )
}

/** Reads an `update.json`. Throws [IllegalArgumentException] if it is no release in a format that Duskcord knows. */
internal fun parseRelease(text: String): ReleaseInfo {
    val data = runCatching { DuskcordJson.parseToJsonElement(text) }.getOrNull() as? JsonObject
        ?: throw IllegalArgumentException("The update file is no JSON object")
    val format = (data["format"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull
    require(format == RELEASE_FORMAT.toLong()) { "The update file has the unknown format $format" }
    return readRelease(data) ?: throw IllegalArgumentException("The update file names no version")
}

/** Reads `updates.json`. A file that is missing or broken gives an empty state. */
internal fun readUpdatesState(text: String?): UpdatesState {
    if (text.isNullOrEmpty()) return UpdatesState()
    val data = runCatching { DuskcordJson.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: return UpdatesState()
    if ((data["format"] as? JsonPrimitive)?.longOrNull != RELEASE_FORMAT.toLong()) return UpdatesState()

    val checkedAt = (data["checkedAt"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it > 0 }
    val latestValue = data["latest"]
    val latest = if (latestValue is JsonNull) null else readRelease(latestValue)
    // A time without an answer, or an answer without a time, is half a check
    val answered = checkedAt != null && (latestValue is JsonNull || latest != null)
    return UpdatesState(
        checkedAt = checkedAt.takeIf { answered },
        latest = latest.takeIf { answered },
        notified = readText(data["notified"], MAX_NAME_LENGTH),
        seen = readText(data["seen"], MAX_NAME_LENGTH),
    )
}

/** Writes [state] in the format of `updates.json`. */
internal fun writeUpdatesState(state: UpdatesState): String = buildJsonObject {
    put("format", RELEASE_FORMAT)
    if (state.checkedAt != null) {
        put("checkedAt", state.checkedAt)
        put("latest", state.latest?.let(::releaseJson) ?: JsonNull)
    }
    state.notified?.let { put("notified", it) }
    state.seen?.let { put("seen", it) }
}.toString()

private fun versionJson(version: VersionInfo) = buildJsonObject {
    put("versionName", version.versionName)
    put("versionCode", version.versionCode)
}

private fun changesJson(changes: Changes) = buildJsonObject {
    for ((group, items) in changes) put(group, JsonArray(items.map(::JsonPrimitive)))
}

private fun releaseJson(release: ReleaseInfo) = buildJsonObject {
    put("versionName", release.version.versionName)
    put("versionCode", release.version.versionCode)
    release.date?.let { put("date", it) }
    release.changes?.let { all ->
        put("changes", buildJsonObject { all.forEach { (lang, c) -> put(lang, changesJson(c)) } })
    }
    release.launcher?.let { put("launcher", versionJson(it)) }
    release.discord?.let { put("discord", versionJson(it)) }
}

/** Reads the changelog that comes with Duskcord, newest first. Entries it can't read are left out. */
internal fun parseChangelog(text: String): List<ChangelogEntry> {
    val data = runCatching { DuskcordJson.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: return emptyList()
    val releases = data["releases"] as? JsonArray ?: return emptyList()
    return releases.mapNotNull { value ->
        val entry = value as? JsonObject ?: return@mapNotNull null
        val version = (entry["version"] as? JsonPrimitive)?.contentOrNull ?: return@mapNotNull null
        val date = (entry["date"] as? JsonPrimitive)?.contentOrNull?.takeIf(DATE::matches) ?: return@mapNotNull null
        val changes = readChangesByLanguage(entry["changes"]) ?: return@mapNotNull null
        ChangelogEntry(version, date, changes)
    }
}

/** The entry of [version], if the changelog has one. */
internal fun List<ChangelogEntry>.entryOf(version: String) = firstOrNull { compareVersions(it.version, version) == 0 }

/** A repository on GitHub, as `RepositoryRegex` of the other client takes it. */
private val REPOSITORY = Regex("^https://github\\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$")

/**
 * The update file of the newest release of [repository], as `updateFileUrl` of the other client builds it. Null for
 * an address that isn't a repository on GitHub, or for a build that names none.
 */
internal fun updateFileUrl(repository: String?): String? {
    val address = repository?.trimEnd('/')
    if (address.isNullOrEmpty() || !REPOSITORY.matches(address)) return null
    val name = address.substringAfterLast('/')
    if (name == "." || name == "..") return null
    return "$address/releases/latest/download/update.json"
}

/** The page of [repository] that lists its releases, for a phone without the launcher. */
internal fun releasesPageUrl(repository: String?): String? =
    updateFileUrl(repository)?.let { it.substring(0, it.indexOf("/releases/")) + "/releases/latest" }
