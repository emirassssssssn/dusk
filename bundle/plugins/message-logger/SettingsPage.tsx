import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { AlertActionCreators } from '@duskcord/discord/actions'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { useDeferredValue, useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import {
    countEntries,
    DayChoices,
    formatWhen,
    Limits,
    readOptions,
    search,
} from './log'
import { EntrySheet, openSheet } from './sheets'
import { createLogStore, keyOf, running } from './store'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Entry, Filter, Look, Options, Storage } from './log'
import type { LogStore } from './store'

type Api = PluginApi<{ jsonStorage: Storage }>

/** Long lists are slow to draw, so they come in parts. */
const PartSize = 50

let pageStore: LogStore | undefined

const createStyles = () => {
    const colors: Record<string, any> = Tokens.default.colors ?? {}
    return Design.createStyles({
        notice: {
            padding: 16,
            gap: 8,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.BORDER_SUBTLE,
            backgroundColor: colors.CARD_BACKGROUND_DEFAULT,
        },
    })
}
let useStyles: ReturnType<typeof createStyles> | undefined

const Filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'deleted', label: 'Deleted' },
    { value: 'edited', label: 'Edited' },
]

const Looks: { value: Look; label: string; subLabel: string }[] = [
    {
        value: 'highlight',
        label: 'Red background',
        subLabel: 'Like a mention, in red',
    },
    { value: 'line', label: 'Red line', subLabel: 'Only the line on the left' },
    { value: 'none', label: 'No color', subLabel: 'Only the word "deleted"' },
]

const describeDays = (days: number) =>
    days ? `${days} day${days === 1 ? '' : 's'}` : 'Until the limit'

const oneLine = (text: string) => {
    const line = text.replace(/\s+/g, ' ').trim()
    return line.length > 120 ? `${line.slice(0, 120)}…` : line || '(no text)'
}

export default function SettingsPage({ api }: { api: Api }) {
    // The page only opens while the plugin runs, but a store of its own costs nothing
    const store =
        running.store ?? (pageStore ??= createLogStore(api.jsonStorage))
    const options = readOptions(api.jsonStorage.use())
    const entries = store.entries()

    // New entries wait a moment before they are saved, and the list should have them
    useEffect(() => void store.flush(), [store])

    const set = (changes: Partial<Options>) => void store.setOptions(changes)

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 48 }}>
                    <Notice />
                    <LogList entries={entries} store={store} />
                    <Design.TableRowGroup
                        description="Deleted messages are only in the chat until it loads again, or until you remove them from the menu of the message."
                        title="In the chat"
                    >
                        <Design.TableSwitchRow
                            icon={<TableRowAssetIcon name="ChatIcon" />}
                            label="Keep deleted messages"
                            onValueChange={keepInChat => set({ keepInChat })}
                            subLabel="They stay where they were, marked as deleted"
                            value={options.keepInChat}
                        />
                    </Design.TableRowGroup>
                    {options.keepInChat && (
                        <Design.TableRadioGroup<Look>
                            onChange={look => set({ look })}
                            title="Look of deleted messages"
                            value={options.look}
                        >
                            {Looks.map(look => (
                                <Design.TableRadioRow
                                    key={look.value}
                                    label={look.label}
                                    subLabel={look.subLabel}
                                    value={look.value}
                                />
                            ))}
                        </Design.TableRadioGroup>
                    )}
                    <Design.TableRowGroup title="What to save">
                        <Design.TableSwitchRow
                            icon={<TableRowAssetIcon name="TrashIcon" />}
                            label="Deleted messages"
                            onValueChange={saveDeleted => set({ saveDeleted })}
                            value={options.saveDeleted}
                        />
                        <Design.TableSwitchRow
                            icon={<TableRowAssetIcon name="PencilIcon" />}
                            label="Edits"
                            onValueChange={saveEdits => set({ saveEdits })}
                            subLabel="The text before and after, for Edit history"
                            value={options.saveEdits}
                        />
                        <Design.TableSwitchRow
                            icon={<TableRowAssetIcon name="ServerIcon" />}
                            label="Servers"
                            onValueChange={servers => set({ servers })}
                            value={options.servers}
                        />
                        <Design.TableSwitchRow
                            icon={<TableRowAssetIcon name="ChatSmileIcon" />}
                            label="Direct messages"
                            onValueChange={directMessages =>
                                set({ directMessages })
                            }
                            subLabel="Also groups"
                            value={options.directMessages}
                        />
                        <Design.TableSwitchRow
                            icon={<TableRowAssetIcon name="UserIcon" />}
                            label="Skip my own messages"
                            onValueChange={ignoreOwn => set({ ignoreOwn })}
                            subLabel="When off, what you delete also stays"
                            value={options.ignoreOwn}
                        />
                        <Design.TableSwitchRow
                            icon={<TableRowAssetIcon name="RobotIcon" />}
                            label="Skip bots"
                            onValueChange={ignoreBots => set({ ignoreBots })}
                            value={options.ignoreBots}
                        />
                    </Design.TableRowGroup>
                    <Design.TableRadioGroup<string>
                        description="The oldest entries go first."
                        onChange={limit => set({ limit: Number(limit) })}
                        title="Most entries"
                        value={String(options.limit)}
                    >
                        {Limits.map(limit => (
                            <Design.TableRadioRow
                                key={limit}
                                label={`${limit} entries`}
                                value={String(limit)}
                            />
                        ))}
                    </Design.TableRadioGroup>
                    <Design.TableRadioGroup<string>
                        onChange={days => set({ days: Number(days) })}
                        title="Keep entries for"
                        value={String(options.days)}
                    >
                        {DayChoices.map(days => (
                            <Design.TableRadioRow
                                key={days}
                                label={describeDays(days)}
                                value={String(days)}
                            />
                        ))}
                    </Design.TableRadioGroup>
                    <Design.Button
                        disabled={!entries.length}
                        onPress={() => confirmClear(store, entries.length)}
                        text="Clear the log"
                        variant="destructive"
                    />
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}

function Notice() {
    useStyles ??= createStyles()
    const styles = useStyles()
    return (
        <View style={styles.notice}>
            <Design.Text color="text-strong" variant="text-md/bold">
                Stays on this phone
            </Design.Text>
            <Design.Text color="text-default" variant="text-sm/medium">
                The log is only in the files of Duskcord on this phone. The
                plugin never sends it anywhere. It can only save messages that
                Discord had loaded.
            </Design.Text>
            <Design.Text color="text-muted" variant="text-sm/medium">
                Saving what other people deleted is your own responsibility.
                Respect their privacy and the rules of your servers.
            </Design.Text>
        </View>
    )
}

function LogList({ entries, store }: { entries: Entry[]; store: LogStore }) {
    const [filter, setFilter] = useState<Filter>('all')
    const [query, setQuery] = useState('')
    const [shown, setShown] = useState(PartSize)
    const deferredQuery = useDeferredValue(query)
    const now = Date.now()

    const found = search(entries, filter, deferredQuery)
    const counts = countEntries(entries)

    const open = (entry: Entry) =>
        openSheet('ENTRY', EntrySheet, {
            entry,
            onRemove: () => void store.remove(entry),
        })

    return (
        <Design.Stack spacing={12}>
            <Design.TextInput
                isClearable
                onChange={(text: string) => {
                    setQuery(text)
                    setShown(PartSize)
                }}
                onClear={() => setQuery('')}
                placeholder="Search text, names or places"
                value={query}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
                {Filters.map(({ value, label }) => (
                    <View key={value} style={{ flex: 1 }}>
                        <Design.Button
                            onPress={() => {
                                setFilter(value)
                                setShown(PartSize)
                            }}
                            size="sm"
                            text={label}
                            variant={filter === value ? 'primary' : 'secondary'}
                        />
                    </View>
                ))}
            </View>
            <Design.TableRowGroup
                description={
                    entries.length
                        ? 'Tap an entry for all of its text.'
                        : 'Nothing is saved yet. Deleted and edited messages show up here.'
                }
                hasIcons
                title={`Log · ${counts.deleted} deleted, ${counts.edited} edited`}
            >
                {found.slice(0, shown).map(entry => (
                    <Design.TableRow
                        icon={
                            <TableRowAssetIcon
                                name={
                                    entry.kind === 'deleted'
                                        ? 'TrashIcon'
                                        : 'PencilIcon'
                                }
                            />
                        }
                        key={keyOf(entry)}
                        label={`${entry.author} · ${entry.place}`}
                        labelLineClamp={1}
                        onPress={() => open(entry)}
                        subLabel={oneLine(
                            entry.kind === 'edited'
                                ? `${entry.content} → ${entry.after ?? ''}`
                                : entry.content,
                        )}
                        subLabelLineClamp={2}
                        trailing={
                            <Design.TableRow.TrailingText
                                text={formatWhen(entry.at, now)}
                            />
                        }
                    />
                ))}
            </Design.TableRowGroup>
            {entries.length > 0 && !found.length && (
                <Design.Text color="text-muted" variant="text-sm/medium">
                    No entry matches the search.
                </Design.Text>
            )}
            {found.length > shown && (
                <Design.Button
                    onPress={() => setShown(shown + PartSize)}
                    text={`Show more (${found.length - shown} left)`}
                    variant="secondary"
                />
            )}
        </Design.Stack>
    )
}

function confirmClear(store: LogStore, count: number) {
    AlertActionCreators.openAlert(
        'MESSAGE_LOGGER_CLEAR',
        <Design.AlertModal
            actions={
                <>
                    <Design.AlertActionButton
                        onPress={() => void store.clear()}
                        text="Clear"
                        variant="destructive"
                    />
                    <Design.AlertActionButton
                        text="Cancel"
                        variant="secondary"
                    />
                </>
            }
            content={`All ${count} entries will be gone from this phone. Messages in the chat stay as they are.`}
            title="Clear the log?"
        />,
    )
}
