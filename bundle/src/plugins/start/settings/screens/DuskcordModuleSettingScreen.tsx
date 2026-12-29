import { getAssetIdByName } from '@duskcord/assets'
import { styles } from '@duskcord/components/_'
import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { confirm, showActionsSheet, showToast } from '@duskcord/ui'
import { getErrorStack } from '@duskcord/utils/error'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useNavigation, useRoute } from '@react-navigation/native'
import { memo, useCallback, useMemo } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { cleanText } from '~/console/text'
import { getModuleRegistry } from '~/module-browser'
import {
    formatFinderCode,
    formatMemberCode,
    suggestPropsFinder,
} from '~/module-browser/finder'
import { StateLabels } from '~/module-browser/labels'
import { t } from '~/module-browser/messages'
import { MaxDependents } from '~/module-browser/registry'
import {
    describeValue,
    readMembers,
    resolveMember,
} from '~/module-browser/values'
import { RouteNames, Setting } from '../constants'
import type { NavigationProp } from '@react-navigation/core'
import type { Entry } from '~/module-browser/values'

const { IconButton, Stack, Text } = Design

const CopyIcon = getAssetIdByName('CopyIcon')!

/** Longest error text shown. */
const MaxErrorLength = 4000

export interface ModuleParams {
    id: number
    /** Members of the exports to go down, which the user chose. */
    at?: readonly string[]
}

type Item =
    | { type: 'heading'; key: string; text: string }
    | { type: 'fact'; key: string; label: string; value: string }
    | {
          type: 'note'
          key: string
          text: string
          isError?: boolean
          isCode?: boolean
      }
    | { type: 'entry'; key: string; entry: Entry }
    | { type: 'module'; key: string; id: number }

const NoMembers: readonly string[] = []

const useItemStyles = Design.createStyles({
    heading: {
        paddingTop: 16,
        paddingBottom: 4,
    },
    fact: {
        flexDirection: 'row',
        gap: 12,
        paddingVertical: 4,
    },
    label: {
        width: 72,
    },
    row: {
        paddingVertical: 6,
        gap: 2,
    },
    code: {
        fontFamily: 'monospace',
    },
})

function describeError(error: unknown) {
    try {
        return cleanText(getErrorStack(error), MaxErrorLength)
    } catch {
        return t.unreadable
    }
}

const isObjectLike = (value: unknown) =>
    (typeof value === 'object' && value !== null) || typeof value === 'function'

function moduleList(
    items: Item[],
    prefix: string,
    heading: string,
    ids: readonly number[],
) {
    items.push({ type: 'heading', key: prefix, text: heading })
    for (const id of ids.slice(0, MaxDependents))
        items.push({ type: 'module', key: `${prefix}:${id}`, id })
    if (ids.length > MaxDependents)
        items.push({
            type: 'note',
            key: `${prefix}:more`,
            text: t.more(ids.length - MaxDependents),
        })
}

/** Everything the page shows, as rows of one list, as a module can have thousands of them. */
function buildItems(id: number, at: readonly string[]): Item[] {
    const registry = getModuleRegistry()
    const info = registry.info(id)
    if (!info) return [{ type: 'note', key: 'missing', text: t.notFound }]

    const items: Item[] = []
    const isRoot = !at.length

    if (isRoot) {
        items.push(
            { type: 'fact', key: 'id', label: t.id, value: String(id) },
            {
                type: 'fact',
                key: 'state',
                label: t.state,
                value: StateLabels[info.state](),
            },
            {
                type: 'fact',
                key: 'path',
                label: t.path,
                value: info.path ?? t.noPath,
            },
        )
        if (registry.isSkipped(id))
            items.push({ type: 'note', key: 'skipped', text: t.skipped })
        if (info.state === 'failed')
            items.push(
                { type: 'heading', key: 'error', text: t.error },
                {
                    type: 'note',
                    key: 'stack',
                    text: describeError(registry.errorOf(id)),
                    isError: true,
                    isCode: true,
                },
            )
    }

    items.push({
        type: 'heading',
        key: 'exports',
        text: isRoot ? t.exports : formatMemberCode(at),
    })

    if (info.state !== 'loaded')
        items.push({ type: 'note', key: 'not-loaded', text: t.notLoaded })
    else {
        const resolved = resolveMember(registry.exportsOf(id), at)
        if (!resolved.found)
            items.push({ type: 'note', key: 'unreadable', text: t.unreadable })
        else {
            const { value } = resolved
            if (!isRoot)
                items.push({
                    type: 'note',
                    key: 'value',
                    text: cleanText(describeValue(value).summary, 300),
                    isCode: true,
                })

            const { entries, methods, more } = readMembers(value)
            for (const entry of entries)
                items.push({ type: 'entry', key: `entry:${entry.key}`, entry })
            if (more)
                items.push({ type: 'note', key: 'more', text: t.more(more) })
            if (isObjectLike(value) && !entries.length && !methods.length)
                items.push({
                    type: 'note',
                    key: 'empty',
                    text: t.nothingInside,
                })
            if (methods.length)
                items.push(
                    { type: 'heading', key: 'methods', text: t.methods },
                    {
                        type: 'note',
                        key: 'method-list',
                        text: methods.join(', '),
                        isCode: true,
                    },
                )
        }
    }

    if (isRoot) {
        const imports = registry.dependenciesOf(id)
        const users = registry.dependentsOf(id)
        moduleList(items, 'imports', t.imports(imports.length), imports)
        moduleList(items, 'users', t.usedBy(users.length), users)
    }

    return items
}

function copy(text: string) {
    Clipboard.setString(text)
    showToast({
        key: 'duskcord-modules-copied',
        text: t.copied,
        icon: 'CopyIcon',
    })
}

function copyNamesFinder(id: number) {
    const registry = getModuleRegistry()
    const finder = registry.isSkipped(id)
        ? undefined
        : suggestPropsFinder(id, {
              loaded: registry.loadedIds(),
              exportsOf: registry.exportsOf,
          })

    if (finder) copy(formatFinderCode(finder))
    else
        showToast({
            key: 'duskcord-modules-no-finder',
            text: registry.isSkipped(id) ? t.finderSkipped : t.noFinder,
            kind: 'danger',
        })
}

function showCopyActions(id: number, at: readonly string[]) {
    const info = getModuleRegistry().info(id)
    if (!info) return
    const { path } = info

    showActionsSheet({
        title: t.copy,
        actions: [
            ...(at.length
                ? [
                      {
                          label: t.copyMember,
                          icon: 'CopyIcon',
                          onPress: () => copy(formatMemberCode(at)),
                      },
                  ]
                : []),
            ...(path
                ? [
                      {
                          label: t.finderByPath,
                          subLabel: t.finderByPathDescription,
                          icon: 'CopyIcon',
                          onPress: () =>
                              copy(formatFinderCode({ kind: 'path', path })),
                      },
                  ]
                : []),
            {
                label: t.finderByNames,
                subLabel: t.finderByNamesDescription,
                icon: 'CopyIcon',
                isDisabled: info.state !== 'loaded',
                onPress: () => copyNamesFinder(id),
            },
            ...(path
                ? [
                      {
                          label: t.copyPath,
                          icon: 'CopyIcon',
                          onPress: () => copy(path),
                      },
                  ]
                : []),
            {
                label: t.copyId,
                icon: 'CopyIcon',
                onPress: () => copy(String(id)),
            },
        ],
    })
}

export default function DuskcordModuleSettingScreen() {
    useLanguage()
    const navigation = useNavigation<NavigationProp<any>>()
    const { id, at = NoMembers } = (useRoute().params ??
        {}) as Partial<ModuleParams>

    const info = id === undefined ? undefined : getModuleRegistry().info(id)
    const items = useMemo(
        () =>
            id === undefined
                ? [{ type: 'note', key: 'missing', text: t.notFound } as Item]
                : buildItems(id, at),
        [id, at],
    )

    const push = useCallback(
        (params: ModuleParams) => {
            const stack = navigation as NavigationProp<any> & {
                push?: (name: string, params?: object) => void
            }
            if (stack.push)
                stack.push(RouteNames[Setting.DuskcordModule], params)
            else navigation.navigate(RouteNames[Setting.DuskcordModule], params)
        },
        [navigation],
    )

    const openEntry = useCallback(
        async (entry: Entry) => {
            if (id === undefined) return
            if (entry.kind === 'getter') {
                const isSure = await confirm({
                    title: t.readTitle,
                    content: t.readDescription,
                    confirmText: t.read,
                    cancelText: t.cancel,
                })
                if (!isSure) return
            }
            push({ id, at: [...at, entry.key] })
        },
        [id, at, push],
    )

    const openModule = useCallback(
        (target: number) => push({ id: target }),
        [push],
    )

    return (
        <Page spacing={8}>
            {id !== undefined && info && (
                <Stack direction="horizontal" spacing={8}>
                    <View style={styles.grow}>
                        <Text
                            variant="heading-md/bold"
                            color="text-strong"
                            selectable
                            style={{ fontFamily: 'monospace' }}
                        >
                            {info.path ?? t.moduleNumber(id)}
                        </Text>
                    </View>
                    <IconButton
                        icon={CopyIcon}
                        accessibilityLabel={t.copy}
                        variant="secondary"
                        onPress={() => showCopyActions(id, at)}
                    />
                </Stack>
            )}
            <FlatList
                style={styles.flex}
                data={items}
                keyExtractor={item => item.key}
                renderItem={({ item }) => (
                    <ItemRow
                        item={item}
                        onEntry={openEntry}
                        onModule={openModule}
                    />
                )}
                initialNumToRender={24}
                windowSize={11}
                contentContainerStyle={{ paddingBottom: 24 }}
            />
        </Page>
    )
}

const ItemRow = memo(function ItemRow({
    item,
    onEntry,
    onModule,
}: {
    item: Item
    onEntry: (entry: Entry) => void
    onModule: (id: number) => void
}) {
    const itemStyles = useItemStyles()

    switch (item.type) {
        case 'heading':
            return (
                <Text
                    variant="text-sm/bold"
                    color="text-strong"
                    style={[
                        itemStyles.heading,
                        item.key !== 'exports' && itemStyles.code,
                    ]}
                >
                    {item.text}
                </Text>
            )
        case 'fact':
            return (
                <View style={itemStyles.fact}>
                    <Text
                        variant="text-sm/medium"
                        color="text-muted"
                        style={itemStyles.label}
                    >
                        {item.label}
                    </Text>
                    <Text
                        variant="text-sm/medium"
                        color="text-default"
                        selectable
                        style={[styles.flex, itemStyles.code]}
                    >
                        {item.value}
                    </Text>
                </View>
            )
        case 'note':
            return (
                <Text
                    variant="text-sm/medium"
                    color={
                        item.isError ? 'text-feedback-critical' : 'text-muted'
                    }
                    selectable
                    style={item.isCode ? itemStyles.code : undefined}
                >
                    {item.text}
                </Text>
            )
        case 'entry':
            return (
                <Pressable
                    style={itemStyles.row}
                    disabled={!item.entry.canOpen}
                    onPress={() => onEntry(item.entry)}
                    accessibilityRole={item.entry.canOpen ? 'button' : 'text'}
                >
                    <Text
                        variant="text-sm/medium"
                        color={
                            item.entry.canOpen ? 'text-link' : 'text-default'
                        }
                        numberOfLines={4}
                        style={itemStyles.code}
                    >
                        {item.entry.line}
                    </Text>
                    {item.entry.kind === 'getter' && (
                        <Text variant="text-xs/medium" color="text-muted">
                            {t.tapToRead}
                        </Text>
                    )}
                </Pressable>
            )
        case 'module':
            return <ModuleLink id={item.id} onPress={onModule} />
    }
})

function ModuleLink({
    id,
    onPress,
}: {
    id: number
    onPress: (id: number) => void
}) {
    const itemStyles = useItemStyles()
    const info = getModuleRegistry().info(id)

    return (
        <Pressable
            style={itemStyles.row}
            onPress={() => onPress(id)}
            accessibilityRole="button"
        >
            <Text
                variant="text-sm/medium"
                color="text-link"
                numberOfLines={2}
                style={itemStyles.code}
            >
                {info?.path ?? t.moduleNumber(id)}
            </Text>
            <Text variant="text-xs/medium" color="text-muted">
                {info ? `#${id}  ${StateLabels[info.state]()}` : `#${id}`}
            </Text>
        </Pressable>
    )
}
