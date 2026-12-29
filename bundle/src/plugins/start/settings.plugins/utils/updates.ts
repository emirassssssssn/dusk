import { pList, resyncPluginSources } from '@duskcord/plugins/_'
import {
    breakingIssuesOf,
    listRepos,
    listUpdates,
    refreshAllRepos,
    selectSafeUpdates,
    updatePlugins,
} from '@duskcord/plugins/_/repositories'
import { noop } from '@duskcord/utils/callback'
import { createStore } from 'zustand/vanilla'
import { translatePlugin } from '~/plugins/messages'
import { api } from '..'
import { t } from '../messages'
import { showErrorToast } from './alerts'
import { messageOf } from './strings'
import type {
    PluginUpdate,
    ResolveIssue,
} from '@duskcord/plugins/_/repositories'

export interface UpdatesState {
    /** Listed updates, `null` until first listed. */
    updates: PluginUpdate[] | null
    /** Repository names keyed by URL. */
    repoNames: Record<string, string | null>
    /** IDs of updates to install. */
    selected: ReadonlySet<string>
    checking: boolean
    installing: boolean
}

export const updatesStore = createStore<UpdatesState>(() => ({
    updates: null,
    repoNames: {},
    selected: new Set(),
    checking: false,
    installing: false,
}))

/**
 * Lists updates into {@link updatesStore}, selecting safe updates. If {@link refresh} is true, refreshes repositories first.
 *
 * Resolves `false` when some failed to refresh.
 */
export async function loadUpdates(refresh: boolean): Promise<boolean> {
    updatesStore.setState({ checking: true })
    try {
        let refreshed = true
        if (refresh) {
            const { errors } = await refreshAllRepos()
            refreshed = !errors.length
            if (refreshed)
                await api.jsonStorage.set({ lastUpdateCheck: Date.now() })
            else
                showErrorToast(
                    errors
                        .map(e => `${e.url}: ${messageOf(e.error)}`)
                        .join('\n'),
                    'REFRESH_ERROR',
                )
        }

        const [updates, repos] = await Promise.all([listUpdates(), listRepos()])
        updatesStore.setState({
            updates,
            repoNames: Object.fromEntries(
                repos.map(repo => [repo.url, repo.name]),
            ),
            selected: selectSafeUpdates(updates),
        })

        return refreshed
    } finally {
        updatesStore.setState({ checking: false })
    }
}

export function toggleUpdate(id: string) {
    const selected = new Set(updatesStore.getState().selected)
    if (!selected.delete(id)) selected.add(id)
    updatesStore.setState({ selected })
}

/** Installs selected updates, then lists updates again. */
export async function installSelectedUpdates() {
    updatesStore.setState({ installing: true })
    try {
        const result = await updatePlugins(updatesStore.getState().selected)
        await resyncPluginSources().catch(noop)
        await loadUpdates(false).catch(e =>
            showErrorToast(messageOf(e), 'LOAD_UPDATES_ERROR'),
        )
        return result
    } finally {
        updatesStore.setState({ installing: false })
    }
}

/** Name of installed plugin {@link id}, or the ID itself. */
export function nameOf(id: string) {
    const name = pList.get(id)?.manifest.name
    return name == null ? id : translatePlugin(name)
}

/** Describes {@link issue} for users, naming installed plugins by name. */
export function describeIssue(issue: ResolveIssue): string {
    switch (issue.type) {
        case 'breaks':
            return t.issueBreaks(
                nameOf(issue.dependent),
                nameOf(issue.id),
                issue.range,
                Boolean(issue.fixedBy),
            )
        case 'conflict':
            return t.issueConflict(
                nameOf(issue.dependent),
                issue.dependentVersion,
                nameOf(issue.id),
                issue.range,
                issue.version,
            )
        case 'unresolved': {
            const name = nameOf(issue.id)
            const problem =
                issue.reason === 'held'
                    ? t.issuePaused(name, issue.installed, issue.range)
                    : issue.reason === 'target'
                      ? `${issue.detail}`
                      : t.issueNoVersion(name, issue.range)
            return issue.optional
                ? t.issueSkipsOptional(name, problem)
                : problem
        }
        case 'unavailable':
            return issue.version
                ? t.issueVersionUnavailable(issue.version)
                : t.issueUnavailable
        case 'held':
            return t.issueHeld(issue.version)
        case 'downgrade':
            return t.issueDowngrade(issue.from, issue.to)
        case 'upToDate':
            return t.issueUpToDate
    }
}

/** Lists notes about {@link update} under the currently {@link selected}, most severe first. */
export function updateNotesOf(
    update: PluginUpdate,
    selected: ReadonlySet<string>,
): UpdateNote[] {
    const warn = (issue: ResolveIssue): UpdateNote => ({
        text: describeIssue(issue),
        warning: true,
    })

    if (update.blocker) return [warn(update.blocker)]

    const notes = breakingIssuesOf(update, selected).map(warn)

    // Breaks fixed by selected updates stay quiet
    for (const issue of update.warnings)
        if (issue.type !== 'breaks' && issue.type !== 'conflict')
            notes.push(warn(issue))

    if (update.channelVersion)
        notes.push({
            text: t.noteChannelFallback(
                update.channelVersion,
                update.channel,
                update.available,
            ),
            warning: false,
        })

    for (const action of update.includes)
        notes.push({
            text: action.replaces
                ? t.noteAlsoUpdates(nameOf(action.id), action.version)
                : t.noteAlsoInstalls(nameOf(action.id), action.version),
            warning: false,
        })

    return notes
}

export interface UpdateNote {
    text: string
    /** {@link ResolveIssue}. */
    warning: boolean
}

/** Download size of {@link update} with its included actions. */
export const updateSizeOf = (update: PluginUpdate) =>
    update.includes.reduce((total, action) => total + action.size, update.size)
