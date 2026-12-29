import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import {
    ActionSheetActionCreators,
    ToastActionCreators,
} from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { View } from 'react-native'
import { formatWhen } from './log'
import type { ComponentType } from 'react'
import type { Entry } from './log'

const KeyPrefix = 'MESSAGE_LOGGER_'

export function copy(text: string) {
    try {
        Clipboard.setString(text)
        ToastActionCreators.open(`${KeyPrefix}COPIED`, { text: 'Copied' })
    } catch {}
}

/** Closes the menu of the message, if there is one, and opens another sheet. */
export function openSheet<T extends object>(
    key: string,
    Sheet: ComponentType<T>,
    props: T,
) {
    ActionSheetActionCreators.hideActionSheet()
    ActionSheetActionCreators.openLazy(
        Promise.resolve({ default: Sheet as ComponentType<any> }),
        KeyPrefix + key,
        props,
    )
}

const closeSheet = (key: string) => {
    try {
        ActionSheetActionCreators.hideActionSheet(KeyPrefix + key)
    } catch {}
}

export interface Version {
    text: string
    at: number
}

/** The rows of the plugin in the menu of a message. */
export function LoggerMenu({
    isKept,
    versions,
    onRemove,
}: {
    isKept: boolean
    versions: Version[]
    onRemove(): void
}) {
    return (
        <Design.TableRowGroup hasIcons>
            {versions.length > 1 ? (
                <Design.TableRow
                    icon={<TableRowAssetIcon name="ClockIcon" />}
                    label="Edit history"
                    onPress={() =>
                        openSheet('HISTORY', HistorySheet, { versions })
                    }
                    subLabel={`${versions.length - 1} edit${versions.length > 2 ? 's' : ''} saved`}
                />
            ) : null}
            {isKept ? (
                <Design.TableRow
                    icon={<TableRowAssetIcon name="TrashIcon" />}
                    label="Remove from chat"
                    onPress={() => {
                        ActionSheetActionCreators.hideActionSheet()
                        onRemove()
                    }}
                    subLabel="It was deleted. The log keeps its text."
                />
            ) : null}
        </Design.TableRowGroup>
    )
}

function HistorySheet({ versions }: { versions: Version[] }) {
    const now = Date.now()
    return (
        <Design.ActionSheet
            header={<Design.BottomSheetTitleHeader title="Edit history" />}
            scrollable
        >
            <Design.Stack spacing={16} style={{ paddingVertical: 16 }}>
                <Design.TableRowGroup description="Oldest first. Tap a version to copy it.">
                    {versions.map((version, i) => (
                        <Design.TableRow
                            key={`${version.at}.${i}`}
                            label={
                                i === 0
                                    ? `Sent · ${formatWhen(version.at, now)}`
                                    : `Edit ${i} · ${formatWhen(version.at, now)}`
                            }
                            onPress={() => copy(version.text)}
                            subLabel={version.text || '(no text)'}
                        />
                    ))}
                </Design.TableRowGroup>
            </Design.Stack>
        </Design.ActionSheet>
    )
}

/** The whole of one entry of the log. */
export function EntrySheet({
    entry,
    onRemove,
}: {
    entry: Entry
    onRemove(): void
}) {
    const now = Date.now()
    const isDeleted = entry.kind === 'deleted'

    const details = [
        { label: 'Author', value: entry.author },
        { label: 'Where', value: entry.place },
        { label: 'Sent', value: formatWhen(entry.sentAt, now) },
        {
            label: isDeleted ? 'Deleted' : 'Edited',
            value: formatWhen(entry.at, now),
        },
        ...(entry.files ?? []).map(name => ({ label: 'File', value: name })),
        { label: 'Message ID', value: entry.id },
    ]

    return (
        <Design.ActionSheet
            header={
                <Design.BottomSheetTitleHeader
                    title={isDeleted ? 'Deleted message' : 'Edited message'}
                />
            }
            scrollable
        >
            <Design.Stack spacing={16} style={{ paddingVertical: 16 }}>
                <TextBlock
                    label={isDeleted ? 'Text' : 'Before'}
                    text={entry.content}
                />
                {!isDeleted && (
                    <TextBlock label="After" text={entry.after ?? ''} />
                )}
                <Design.TableRowGroup description="Tap a line to copy it.">
                    {details.map(({ label, value }, i) => (
                        <Design.TableRow
                            key={`${label}.${i}`}
                            label={label}
                            onPress={() => copy(value)}
                            subLabel={value}
                        />
                    ))}
                </Design.TableRowGroup>
                <Design.Button
                    onPress={() => {
                        closeSheet('ENTRY')
                        onRemove()
                    }}
                    text="Remove from log"
                    variant="destructive"
                />
            </Design.Stack>
        </Design.ActionSheet>
    )
}

function TextBlock({ label, text }: { label: string; text: string }) {
    return (
        <View style={{ gap: 6 }}>
            <Design.Text color="text-muted" variant="text-xs/semibold">
                {label.toUpperCase()}
            </Design.Text>
            <Design.Text
                color="text-default"
                selectable
                variant="text-md/medium"
            >
                {text || '(no text)'}
            </Design.Text>
            {!!text && (
                <Design.Button
                    onPress={() => copy(text)}
                    size="sm"
                    text="Copy"
                    variant="secondary"
                />
            )}
        </View>
    )
}
