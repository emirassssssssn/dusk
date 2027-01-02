import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { ToastActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { getSideButtons } from './buttons'
import { openColor, SizeField, Swatch } from './fields'
import { ColorLabels, Presets, SizeInfos } from './look'
import Preview from './Preview'
import { isPhoenix } from './phoenix'
import {
    DefaultSettings,
    exportSettings,
    importSettings,
    readSettings,
} from './settings'
import { openAdd, openButton } from './sheets'
import { updateSettings } from './store'
import type { PluginApi } from '@duskcord/plugins/types'
import type { ComponentType } from 'react'
import type { Side } from './layout'
import type { ColorName, SizeName } from './look'
import type { Settings } from './settings'
import type { SavedSettings, Storage } from './store'

interface TabProps {
    change(change: Partial<Settings>): void
    settings: Settings
    storage: Storage
}

const toast = (text: string) =>
    ToastActionCreators.open('BETTER_CHATBOX', { text })

export default function SettingsPage({
    api: { jsonStorage: storage },
}: {
    api: PluginApi<{ jsonStorage: SavedSettings }>
}) {
    const saved = storage.use()
    const settings = useMemo(() => readSettings(saved), [saved])
    const [tab, setTab] = useState<keyof typeof Tabs>('Buttons')
    const Tab = Tabs[tab]

    const change = (next: Partial<Settings>) =>
        updateSettings(storage, current => ({ ...current, ...next }))

    return (
        <Page spacing={16}>
            <Preview settings={settings} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
                {(Object.keys(Tabs) as (keyof typeof Tabs)[]).map(name => (
                    <Design.Button
                        key={name}
                        onPress={() => setTab(name)}
                        size="sm"
                        text={name}
                        variant={name === tab ? 'primary' : 'secondary'}
                    />
                ))}
            </View>
            <ScrollView
                key={tab}
                keyboardShouldPersistTaps="handled"
                style={{ flex: 1 }}
            >
                <Design.Stack spacing={24} style={{ paddingBottom: 48 }}>
                    <Tab
                        change={change}
                        settings={settings}
                        storage={storage}
                    />
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}

/** What a tab changes in Discord's Phoenix client, which draws its bar itself. */
const PhoenixNote = ({ children }: { children: string }) =>
    isPhoenix() && (
        <Design.Text color="text-muted" variant="text-sm/medium">
            {children}
        </Design.Text>
    )

const Tabs = {
    Buttons: ButtonsTab,
    Shape: ShapeTab,
    Colors: ColorsTab,
    More: MoreTab,
} satisfies Record<string, ComponentType<TabProps>>

function ButtonsTab({ change, settings, storage }: TabProps) {
    const list = (side: Side) => (
        <Design.TableRowGroup
            hasIcons
            title={`${side === 'left' ? 'Left' : 'Right'} of the text`}
        >
            {getSideButtons(settings, side).map(
                ({ description, icon, id, label }) => (
                    <Design.TableRow
                        arrow
                        icon={<TableRowAssetIcon name={icon} />}
                        key={id}
                        label={label}
                        onPress={() => openButton(storage, id)}
                        subLabel={description}
                        subLabelLineClamp={1}
                    />
                ),
            )}
            <Design.TableRow
                icon={<TableRowAssetIcon name="PlusLargeIcon" />}
                label="Add a button"
                onPress={() => openAdd(storage, side)}
            />
        </Design.TableRowGroup>
    )

    return (
        <>
            <PhoenixNote>
                In Phoenix, Discord's own buttons keep their places, and you can
                take them out. The buttons you added stand together beside the
                text. Of the switches below, only the first one works there.
            </PhoenixNote>
            {list('left')}
            {list('right')}
            <Design.TableRowGroup
                description="Buttons of other plugins show up here after you open a chat with them. The send button always stays, as messages would have no way out without it."
                title="While you write"
            >
                <Design.TableSwitchRow
                    label="Hide the buttons you added"
                    onValueChange={hidesAdded => change({ hidesAdded })}
                    subLabel="Leaves more room for the text"
                    value={settings.hidesAdded}
                />
                <Design.TableSwitchRow
                    label="Keep the gift button"
                    onValueChange={keepsGift => change({ keepsGift })}
                    subLabel="Discord hides it while you write"
                    value={settings.keepsGift}
                />
                <Design.TableSwitchRow
                    label="No emoji suggestions"
                    onValueChange={isSuggestionHidden =>
                        change({ isSuggestionHidden })
                    }
                    subLabel="The emoji button never turns into a suggested emoji"
                    value={settings.isSuggestionHidden}
                />
                <Design.TableSwitchRow
                    label="No voice messages"
                    onValueChange={isVoiceHidden => change({ isVoiceHidden })}
                    subLabel="Shows the send button instead of the microphone"
                    value={settings.isVoiceHidden}
                />
            </Design.TableRowGroup>
            {settings.layout && (
                <Design.Button
                    onPress={() => change({ layout: null })}
                    text="Use Discord's buttons"
                    variant="secondary"
                />
            )}
        </>
    )
}

function ShapeTab({ change, settings, storage }: TabProps) {
    const setSize = (name: SizeName, size: number | undefined) =>
        updateSettings(storage, current => {
            const { [name]: _, ...sizes } = current.sizes
            return {
                ...current,
                sizes: size === undefined ? sizes : { ...sizes, [name]: size },
            }
        })

    return (
        <>
            <PhoenixNote>
                In Phoenix, this changes the buttons you added. The bar keeps
                Discord's shape.
            </PhoenixNote>
            <Design.TableRowGroup title="Ready-made">
                {Presets.map(({ description, look, name }) => (
                    <Design.TableRow
                        key={name}
                        label={name}
                        onPress={() =>
                            change({
                                sizes: look.sizes ?? {},
                                isFadeHidden: look.isFadeHidden ?? false,
                            })
                        }
                        subLabel={description}
                    />
                ))}
                <Design.TableRow
                    label="Discord"
                    onPress={() => change({ sizes: {}, isFadeHidden: false })}
                    subLabel="The shape that Discord has"
                />
            </Design.TableRowGroup>
            {(Object.keys(SizeInfos) as SizeName[]).map(name => (
                <SizeField
                    info={SizeInfos[name]}
                    key={name}
                    onChange={size => setSize(name, size)}
                    size={settings.sizes[name]}
                />
            ))}
            <Design.TableRowGroup>
                <Design.TableSwitchRow
                    label="No fade above the bar"
                    onValueChange={isFadeHidden => change({ isFadeHidden })}
                    subLabel="Messages stay clear until they reach the bar"
                    value={settings.isFadeHidden}
                />
            </Design.TableRowGroup>
        </>
    )
}

function ColorsTab({ change, settings, storage }: TabProps) {
    const setColor = (name: ColorName, color: string | undefined) =>
        updateSettings(storage, current => {
            const { [name]: _, ...colors } = current.colors
            return {
                ...current,
                colors: color ? { ...colors, [name]: color } : colors,
            }
        })

    return (
        <>
            <PhoenixNote>
                In Phoenix, this colors your text and the buttons you added. The
                rest keeps Discord's colors.
            </PhoenixNote>
            <Design.TableRowGroup description="Everything without a color of yours follows Discord and its theme.">
                {(Object.keys(ColorLabels) as ColorName[]).map(name => {
                    const color = settings.colors[name]
                    return (
                        <Design.TableRow
                            arrow
                            key={name}
                            label={ColorLabels[name]}
                            onPress={() =>
                                openColor(ColorLabels[name], color, next =>
                                    setColor(name, next),
                                )
                            }
                            subLabel={color ?? 'Discord'}
                            trailing={<Swatch color={color} />}
                        />
                    )
                })}
            </Design.TableRowGroup>
            {Object.keys(settings.colors).length > 0 && (
                <Design.Button
                    onPress={() => change({ colors: {} })}
                    text="Use Discord's colors"
                    variant="secondary"
                />
            )}
        </>
    )
}

function MoreTab({ change, settings, storage }: TabProps) {
    const [placeholder, setPlaceholder] = useState(settings.placeholder)

    async function paste() {
        try {
            const text = await Clipboard.getString()
            // Before anything is saved, so a wrong text changes nothing
            importSettings(text, settings)
            await updateSettings(storage, current =>
                importSettings(text, current),
            )
            toast('Your chat bar has the new setup')
        } catch (e) {
            toast(e instanceof Error ? e.message : String(e))
        }
    }

    return (
        <>
            <PhoenixNote>
                In Phoenix, the placeholder stays Discord's own.
            </PhoenixNote>
            <Design.TextInput
                description="Shown while the text box is empty. {default} stands for Discord's own text, such as “Message #general”."
                label="Placeholder"
                maxLength={100}
                onChange={value => {
                    setPlaceholder(value)
                    change({ placeholder: value })
                }}
                placeholder="{default}"
                value={placeholder}
            />
            <Design.TableRowGroup
                description="A setup has your buttons, their texts, sizes, and colors. The names of your other plugins aren't in it."
                hasIcons
                title="Your setup"
            >
                <Design.TableRow
                    icon={<TableRowAssetIcon name="CopyIcon" />}
                    label="Copy"
                    onPress={() => {
                        Clipboard.setString(exportSettings(settings))
                        toast('Copied')
                    }}
                    subLabel="To keep it, or to share it"
                />
                <Design.TableRow
                    icon={<TableRowAssetIcon name="ClipboardListIcon" />}
                    label="Paste"
                    onPress={paste}
                    subLabel="Replaces your setup with the one in the clipboard"
                />
                <Design.TableRow
                    icon={
                        <TableRowAssetIcon name="TrashIcon" variant="danger" />
                    }
                    label="Start over"
                    onPress={() => {
                        setPlaceholder('')
                        change({ ...DefaultSettings, seen: settings.seen })
                    }}
                    subLabel="Brings back Discord's chat bar"
                    variant="danger"
                />
            </Design.TableRowGroup>
        </>
    )
}
