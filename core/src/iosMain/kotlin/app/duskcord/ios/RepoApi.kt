@file:OptIn(kotlin.experimental.ExperimentalNativeApi::class, kotlinx.cinterop.ExperimentalForeignApi::class)

package app.duskcord.ios

import app.duskcord.core.DuskcordJson
import app.duskcord.core.logger
import app.duskcord.plugins.repos.RepoIndex
import app.duskcord.plugins.repos.RepoStore
import app.duskcord.plugins.repos.UserRepo
import app.duskcord.plugins.repos.parseRepoIndex
import kotlinx.cinterop.ByteVar
import kotlinx.cinterop.CPointer
import kotlinx.cinterop.CPointerVarOf
import kotlinx.cinterop.toKString
import kotlinx.serialization.builtins.ListSerializer

@CName("DuskcordCore_RepoIndexParse")
fun repoIndexParse(
    json: CPointer<ByteVar>?,
    repoUrl: CPointer<ByteVar>?,
    errorOut: CPointer<CPointerVarOf<CPointer<ByteVar>>>?,
): CPointer<ByteVar>? = guard(errorOut) {
    val parsed = parseRepoIndex(
        json = json?.toKString() ?: error("missing index JSON"),
        repoUrl = repoUrl?.toKString() ?: "",
        log = logger("RepoIndex"),
    )
    DuskcordJson.encodeToString(RepoIndex.serializer(), parsed)
}

@CName("DuskcordCore_RepoStoreList")
fun repoStoreList(errorOut: CPointer<CPointerVarOf<CPointer<ByteVar>>>?): CPointer<ByteVar>? = guard(errorOut) {
    pluginPaths
    DuskcordJson.encodeToString(ListSerializer(UserRepo.serializer()), RepoStore.list())
}

@CName("DuskcordCore_RepoStoreSet")
fun repoStoreSet(
    entriesJson: CPointer<ByteVar>?,
    errorOut: CPointer<CPointerVarOf<CPointer<ByteVar>>>?,
): Int = guardInt(errorOut) {
    pluginPaths
    val entries = DuskcordJson.decodeFromString(
        ListSerializer(UserRepo.serializer()),
        entriesJson?.toKString() ?: error("missing repos JSON"),
    )
    RepoStore.set(entries)
}

@CName("DuskcordCore_RepoStoreCacheDir")
fun repoStoreCacheDir(
    url: CPointer<ByteVar>?,
    errorOut: CPointer<CPointerVarOf<CPointer<ByteVar>>>?
): CPointer<ByteVar>? = guard(errorOut) {
    pluginPath(url, "repo URL").let { RepoStore.cacheDirFor(it).toString() }
}

@CName("DuskcordCore_RepoStoreCachedIndexFile")
fun repoStoreCachedIndexFile(
    url: CPointer<ByteVar>?,
    errorOut: CPointer<CPointerVarOf<CPointer<ByteVar>>>?
): CPointer<ByteVar>? = guard(errorOut) {
    pluginPath(url, "repo URL").let { RepoStore.cachedIndexFile(it).toString() }
}

@CName("DuskcordCore_RepoStoreCachedETagFile")
fun repoStoreCachedETagFile(
    url: CPointer<ByteVar>?,
    errorOut: CPointer<CPointerVarOf<CPointer<ByteVar>>>?
): CPointer<ByteVar>? = guard(errorOut) {
    pluginPath(url, "repo URL").let { RepoStore.cachedETagFile(it).toString() }
}
