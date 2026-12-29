import {
    getInternalPluginMeta,
    isPluginPendingUpdate,
    isPluginSystemErrorPayload,
} from '@duskcord/plugins/_'
import { listRepos } from '@duskcord/plugins/_/repositories'
import { formatVersion } from '@duskcord/plugins/utils'
import { noop } from '@duskcord/utils/callback'
import { getLanguage } from '@duskcord/utils/intl'
import { useEffect, useState } from 'react'
import { translatePlugin } from '~/plugins/messages'
import { t } from '../messages'
import type { AnyPlugin } from '@duskcord/plugins/_'

export const formatRepository = (url: string, name: string | null) =>
    name ? `${name} (${url})` : url

export function versionTextOf(plugin: AnyPlugin) {
    const running = formatVersion(plugin.manifest.version)
    const installed = getInternalPluginMeta(plugin).pendingVersion
    if (installed && installed !== running)
        return t.versionAfterReload(running, installed)
    return isPluginPendingUpdate(plugin)
        ? t.versionUpdatePending(running)
        : `v${running}`
}

export function useRepositoryText(repo: string | null, builtIn: boolean) {
    const [name, setName] = useState<string | null>(null)

    useEffect(() => {
        setName(null)
        if (!repo) return
        listRepos().then(repos => {
            setName(repos.find(r => r.url === repo)?.name ?? null)
        }, noop)
    }, [repo])

    if (repo) return formatRepository(repo, name)
    return builtIn ? t.builtIn : t.sideloaded
}

/**
 * Whether the translation of a plugin's name or description contains {@link search}.
 * Letters are compared by the rules of the language, as the `I` of Turkish has its own.
 */
export function translationIncludes(text: string, search: string) {
    const translated = translatePlugin(text)
    if (translated === text) return false

    const language = getLanguage()
    return translated
        .toLocaleLowerCase(language)
        .includes(search.toLocaleLowerCase(language))
}

export function messageOf(e: unknown) {
    if (e instanceof Error) return e.message
    if (isPluginSystemErrorPayload(e)) return e.message
    return String(e)
}

export function formatBytes(bytes: number) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
