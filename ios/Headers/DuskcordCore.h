#pragma once

#include <limits.h>

#ifdef __cplusplus
extern "C" {
#endif

#define DUSKCORD_CORE_INVALID INT_MIN

char *DuskcordCore_VersionParse(const char *value, char **errorOut);
int DuskcordCore_VersionCompare(const char *a, const char *b);
char *DuskcordCore_VersionRangeParse(const char *value, char **errorOut);
int DuskcordCore_VersionRangeSatisfies(const char *range, const char *version);
char *DuskcordCore_ManifestParse(const char *json, char **errorOut);

char *DuskcordCore_RepoIndexParse(const char *json, const char *repoUrl, char **errorOut);
char *DuskcordCore_RepoStoreList(char **errorOut);
int DuskcordCore_RepoStoreSet(const char *entriesJson, char **errorOut);
char *DuskcordCore_RepoStoreCacheDir(const char *url, char **errorOut);
char *DuskcordCore_RepoStoreCachedIndexFile(const char *url, char **errorOut);
char *DuskcordCore_RepoStoreCachedETagFile(const char *url, char **errorOut);

char *DuskcordCore_SourcesStoreAll(char **errorOut);
int DuskcordCore_SourcesStoreSet(const char *pluginId, const char *sourceJson, char **errorOut);
int DuskcordCore_SourcesStoreRemove(const char *pluginId, char **errorOut);
int DuskcordCore_SourcesStoreForgetRepos(const char *repoUrlsJson, char **errorOut);
char *DuskcordCore_SourcesStoreSetHeld(const char *pluginId, int held, char **errorOut);

char *DuskcordCore_ResolveInstall(const char *pluginId, const char *optionsJson,
                                  const char *installedJson, const char *installedDepsJson,
                                  char **errorOut);

char *DuskcordCore_FindUpdates(const char *installedJson, const char *pendingJson,
                               const char *installedDepsJson, char **errorOut);

int DuskcordCore_PluginIdIsValid(const char *id);

char *DuskcordCore_Sha256Hex(const char *data, unsigned long long length, char **errorOut);

char *DuskcordCore_PluginsLoadOrder(const char *manifestsJson, char **errorOut);

char *DuskcordCore_RequiredDependents(const char *manifestsJson, const char *pluginId, char **errorOut);

char *DuskcordCore_StagePluginZip(const char *zipPath, const char *tmpName, char **codeOut, char **errorOut);

char *DuskcordCore_OrderPluginsByDependencies(const char *requestJson, char **errorOut);

char *DuskcordCore_PluginStatesGetSlots(char **errorOut);
char *DuskcordCore_PluginStatesRead(char **errorOut);
int DuskcordCore_PluginStatesSetActiveSlot(const char *slot, int oneShot, char **errorOut);
char *DuskcordCore_PluginStatesUpdate(const char *slot, const char *pluginId,
                                      const char *stateJson, char **errorOut);
int DuskcordCore_PluginStatesActiveFlags(const char *pluginId, char **errorOut);
int DuskcordCore_PluginStatesBootFlags(const char *pluginId, char **errorOut);
int DuskcordCore_PluginStatesSetActiveFlags(const char *pluginId, int mask, char **errorOut);
int DuskcordCore_PluginStatesRemoveAll(const char *pluginId, char **errorOut);
int DuskcordCore_PluginStatesDefaultsBoot(void);
char *DuskcordCore_PluginStatesBootSlot(char **errorOut);

void DuskcordCore_FreeString(char *value);

#ifdef __cplusplus
}
#endif
