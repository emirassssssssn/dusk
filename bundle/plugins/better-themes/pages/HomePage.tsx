import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { reloadApp } from '@duskcord/modules/native/app'
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { getMinutes, getPeriod } from '../auto'
import { readBackup } from '../backup'
import { Examples } from '../examples'
import {
    downloadTheme,
    ImportError,
    importTheme,
    toDownloadUrl,
} from '../importers'
import { compile } from '../language/compile'
import {
    addTheme,
    chooseTheme,
    getLibrary,
    setLayer,
    updateLibrary,
} from '../library'
import {
    getColorTables,
    getMark,
    isRuntimeConnected,
    setMark,
} from '../runtime'
import AutoPage from './AutoPage'
import {
    askToDelete,
    copyBackup,
    copyTheme,
    doubleTheme,
    shareBackup,
    shareTheme,
} from './actions'
import CreatePage, { BaseLabels } from './CreatePage'
import GuidePage from './GuidePage'
import { GalleryCard, useLooks } from './gallery'
import {
    Banner,
    Card,
    Grid,
    IconBadge,
    IconButton,
    Pill,
    Section,
    Tile,
    useKit,
} from './kit'
import {
    addNamedTheme,
    compileSaved,
    getName,
    save,
    toast,
    useCompiled,
    useLatest,
    useLibrary,
    useLookChanges,
} from './model'
import { NowCard } from './NowCard'
import { Screen } from './navigation'
import { MiniPreview, readLook } from './preview'
import { Row } from './rows'
import StudioPage from './StudioPage'
import { closeSheet, confirm, Hint, openSheet, RowStyle, Sheet } from './ui'
import type { Mark } from '../engine/styles'
import type { CompiledTheme } from '../language/theme'
import type { GalleryItem } from './gallery'
import type { Navigation } from './navigation'

/** All themes of the user, and the ways to a new one. */
export default function HomePage({ nav }: { nav: Navigation }) {
    const { active, auto, blocked, layers = [], themes } = useLibrary()
    const [isImporting, setImporting] = useState(false)
    useLookChanges()

    const openTheme = (id: string) =>
        nav.open(nav => <StudioPage id={id} nav={nav} />)

    const add = (code: string, name?: string) =>
        (name ? addNamedTheme(code, name) : addTheme(code)).then(
            openTheme,
            () => toast("The theme couldn't be added"),
        )

    async function importFromClipboard() {
        if (isImporting) return
        setImporting(true)
        try {
            const text = await Clipboard.getString()
            const backup = readBackup(text)
            if (backup) {
                await restore(backup)
                return
            }
            const url = toDownloadUrl(text)
            const { code, notes } = importTheme(
                url ? await downloadTheme(url) : text,
                getColorTables(),
            )
            await add(code)
            if (notes.length) tellNotes(notes)
        } catch (e) {
            confirm({
                title: 'No theme added',
                content:
                    e instanceof ImportError
                        ? `${e.message} Copy the code of a theme, or a link to it, and try again.`
                        : "Something didn't work. Try again.",
                action: 'OK',
                onConfirm() {},
            })
        } finally {
            setImporting(false)
        }
    }

    /** Adds all themes of a backup, each with a name that no other theme has. */
    async function restore(codes: string[]) {
        if (!codes.length) throw new ImportError('The backup has no themes.')
        let count = 0
        try {
            for (const code of codes) {
                const { name } = compile(code, getColorTables()).info
                await (name ? addNamedTheme(code, name) : addTheme(code))
                count++
            }
        } catch {
            // The library is full
        }
        if (!count) throw new ImportError('There is no room for more themes.')
        toast(count === 1 ? 'Added 1 theme' : `Added ${count} themes`)
    }

    const openCreate = () =>
        nav.open(nav => (
            <CreatePage
                nav={nav}
                onChoose={({ code, name, themeName }) => {
                    nav.back()
                    void add(code, themeName ?? name)
                }}
            />
        ))
    const openExamples = () =>
        nav.open(nav => (
            <ExamplesPage
                nav={nav}
                onChoose={({ code, name }) => {
                    nav.back()
                    void add(code, name)
                }}
            />
        ))

    const compiled = useCompiled(themes)
    const compiledOf = (id: string | null | undefined) =>
        compiled[themes.findIndex(theme => theme.id === id)]
    /** The theme that is on, then what lies on top of it. Nothing while one of them isn't ready. */
    const shown = (active === null ? [] : [active, ...layers]).map(compiledOf)
    const isDay = auto && getPeriod(auto, getMinutes()) === 'day'
    const next = auto && compiledOf(isDay ? auto.night : auto.day)
    const blockedTheme = compiled[themes.findIndex(({ id }) => id === blocked)]
    const mark = getMark()

    return (
        <Screen>
            {!isRuntimeConnected() && (
                <Banner
                    actions={[{ text: 'Restart Discord', onPress: reloadApp }]}
                    icon="RefreshIcon"
                    text="Themes have to be there before the first page of Discord. You can already make one now."
                    title="Discord has to restart once"
                    tone="warning"
                />
            )}
            {blocked && blockedTheme && (
                <Banner
                    actions={[
                        {
                            text: 'Turn it on again',
                            onPress: () => save(chooseTheme(blocked)),
                        },
                        {
                            text: 'Leave it off',
                            onPress: () =>
                                save(updateLibrary({ blocked: undefined })),
                        },
                    ]}
                    icon="WarningIcon"
                    text="Discord didn't get ready three times in a row while it was on. The theme may not be the reason."
                    title={`${getName(blockedTheme)} was turned off`}
                    tone="danger"
                />
            )}
            {mark && (
                <Banner
                    actions={[
                        {
                            text: 'Remove the mark',
                            onPress: () => setMark(null),
                        },
                    ]}
                    icon="EyeIcon"
                    text={describeMark(mark)}
                    title="A part is marked"
                />
            )}

            <StudioCard
                isImporting={isImporting}
                onCreate={openCreate}
                onImport={() => void importFromClipboard()}
            />

            {themes.length > 0 && shown.every(theme => theme !== undefined) && (
                <NowCard
                    auto={auto}
                    next={next && getName(next)}
                    shown={shown as CompiledTheme[]}
                />
            )}

            <Section
                about={
                    themes.length > 1
                        ? 'One theme is on at a time. Others can lie on top of it, such as icons over colors: look into the menu of a theme.'
                        : undefined
                }
                title={
                    themes.length
                        ? `Your themes (${themes.length})`
                        : 'Your themes'
                }
            >
                {themes.length ? (
                    themes.map(({ id }, i) => (
                        <ThemeCard
                            isActive={id === active}
                            isLayer={active !== null && layers.includes(id)}
                            key={id}
                            onEdit={() => openTheme(id)}
                            onMore={() => openMenu(id, () => openTheme(id))}
                            onToggle={() =>
                                save(chooseTheme(id === active ? null : id))
                            }
                            theme={compiled[i]}
                        />
                    ))
                ) : (
                    <Card>
                        <Hint>
                            There is no theme yet. Make one in the Studio, or
                            take one of the examples below.
                        </Hint>
                    </Card>
                )}
            </Section>

            <Section
                about="Also reads themes of Duskcord, Vendetta, Revenge, and Bunny. A theme can only change how Discord looks, so it can't run code or read anything."
                title="More"
            >
                <Grid>
                    <Tile
                        about="One theme for the day, one for the night"
                        icon="ClockIcon"
                        note={auto ? 'On' : undefined}
                        onPress={() => nav.open(nav => <AutoPage nav={nav} />)}
                        title="Day and night"
                    />
                    <Tile
                        about="All themes as one text, to keep or to move"
                        icon="DownloadIcon"
                        onPress={() => openSheet(BackupKey, BackupMenu, {})}
                        title="Backup"
                        tone="neutral"
                    />
                    <Tile
                        about="Ready to use, and to learn from"
                        icon="MagicWandIcon"
                        onPress={openExamples}
                        title="Examples"
                    />
                    <Tile
                        about="Everything that the code can do"
                        icon="CircleQuestionIcon"
                        onPress={() => nav.open(nav => <GuidePage nav={nav} />)}
                        title="How theme code works"
                        tone="neutral"
                    />
                </Grid>
            </Section>
        </Screen>
    )
}

const tellNotes = (notes: string[]) =>
    confirm({
        title: 'Added the theme',
        content: notes.join(' '),
        action: 'OK',
        onConfirm() {},
    })

/** The way into the Studio, as the first thing on the page. */
/** What is painted in Discord right now. */
function describeMark({ keys, path }: Mark): string {
    const names = Object.keys(keys)
    const file = path.slice(path.lastIndexOf('/') + 1)
    return names.length === 1
        ? `${names[0]} in ${file} is pink now.`
        : `${names.length} styles of ${file} each have their own color now.`
}

function StudioCard({
    isImporting,
    onCreate,
    onImport,
}: {
    isImporting: boolean
    onCreate(): void
    onImport(): void
}) {
    const styles = useKit()
    const create = useLatest(onCreate)
    const add = useLatest(onImport)

    return useMemo(
        () => (
            <Card>
                {/* Two soft circles in the accent color, behind everything else */}
                <View
                    pointerEvents="none"
                    style={[
                        {
                            position: 'absolute',
                            top: -50,
                            right: -40,
                            width: 150,
                            height: 150,
                            borderRadius: 75,
                            opacity: 0.16,
                        },
                        styles.brand,
                    ]}
                />
                <View
                    pointerEvents="none"
                    style={[
                        {
                            position: 'absolute',
                            bottom: -70,
                            right: 60,
                            width: 130,
                            height: 130,
                            borderRadius: 65,
                            opacity: 0.09,
                        },
                        styles.brand,
                    ]}
                />
                <View style={RowStyle}>
                    <IconBadge name="PaintPaletteIcon" size={48} />
                    <View style={{ flex: 1 }}>
                        <Design.Text
                            color="text-strong"
                            variant="heading-md/bold"
                        >
                            Theme Studio
                        </Design.Text>
                        <Design.Text
                            color="text-muted"
                            variant="text-sm/medium"
                        >
                            Make Discord look the way you like. No code needed.
                        </Design.Text>
                    </View>
                </View>
                <View style={RowStyle}>
                    <View style={{ flex: 1 }}>
                        <Design.Button onPress={create} text="New theme" />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Design.Button
                            disabled={isImporting}
                            onPress={add}
                            text={
                                isImporting
                                    ? 'One moment…'
                                    : 'Add a copied theme'
                            }
                            variant="secondary"
                        />
                    </View>
                </View>
            </Card>
        ),
        [add, create, isImporting, styles],
    )
}

/** The parts of a theme that its card shows. */
function readCard(theme: CompiledTheme) {
    const { author, base, description } = theme.info
    return {
        name: getName(theme),
        about:
            [author && `By ${author}`, description]
                .filter(Boolean)
                .join('. ') || 'No description',
        base: base ? BaseLabels[base] : 'Follows Discord',
        look: readLook(theme),
    }
}

/** Shows a theme with a picture of how it looks. */
function ThemeCard({
    isActive,
    isLayer,
    onEdit,
    onMore,
    onToggle,
    theme,
}: {
    isActive: boolean
    /** Lies on top of the theme that is on. */
    isLayer: boolean
    onEdit(): void
    onMore(): void
    onToggle(): void
    /** Nothing while it isn't ready yet. */
    theme: CompiledTheme | undefined
}) {
    const styles = useKit()
    const edit = useLatest(onEdit)
    const more = useLatest(onMore)
    const toggle = useLatest(onToggle)

    return useMemo(() => {
        const card = theme && readCard(theme)
        return (
            <Card isChosen={isActive || isLayer}>
                <View style={[RowStyle, { alignItems: 'flex-start' }]}>
                    {card ? (
                        <MiniPreview look={card.look} />
                    ) : (
                        <View
                            style={[
                                { width: 104, height: 72, borderRadius: 10 },
                                styles.soft,
                            ]}
                        />
                    )}
                    <View style={{ flex: 1, gap: 4 }}>
                        <Design.Text
                            color="text-strong"
                            lineClamp={1}
                            variant="text-md/bold"
                        >
                            {card?.name ?? 'One moment…'}
                        </Design.Text>
                        <Design.Text
                            color="text-muted"
                            lineClamp={2}
                            variant="text-xs/medium"
                        >
                            {card?.about ?? ' '}
                        </Design.Text>
                        <View style={[RowStyle, { gap: 6 }]}>
                            {isActive && <Pill text="On" tone="positive" />}
                            {isLayer && <Pill text="On top" tone="accent" />}
                            {card && <Pill text={card.base} />}
                        </View>
                    </View>
                </View>
                <View style={RowStyle}>
                    <View style={{ flex: 1 }}>
                        <Design.Button
                            onPress={toggle}
                            size="sm"
                            text={isActive ? 'Turn off' : 'Use'}
                            variant={isActive ? 'secondary' : 'primary'}
                        />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Design.Button
                            onPress={edit}
                            size="sm"
                            text="Edit"
                            variant="secondary"
                        />
                    </View>
                    <IconButton
                        icon="MoreHorizontalIcon"
                        label="More"
                        onPress={more}
                    />
                </View>
            </Card>
        )
    }, [edit, isActive, isLayer, more, styles, theme, toggle])
}

/// WHAT ELSE A THEME CAN DO

const MenuKey = 'THEME'

const openMenu = (id: string, onEdit: () => void) =>
    openSheet(MenuKey, ThemeMenu, { id, onEdit })

/** The latest theme with this id, as the sheet can be open while it changes. */
const findTheme = (id: string) =>
    getLibrary().themes.find(theme => theme.id === id)

function ThemeMenu({ id, onEdit }: { id: string; onEdit(): void }) {
    const saved = findTheme(id)
    if (!saved) return null
    const theme = compileSaved(saved)
    const { active, layers = [] } = getLibrary()
    const isLayer = layers.includes(id)

    /** Closes the sheet first, as two things on top of each other confuse Discord. */
    const run = (action: () => void) => () => {
        closeSheet(MenuKey)
        action()
    }

    return (
        <Sheet title={getName(theme)}>
            <Design.TableRowGroup hasIcons>
                <Row
                    icon="PaintPaletteIcon"
                    label="Open in the Studio"
                    onPress={run(onEdit)}
                />
                {active !== null && active !== id && (
                    <Row
                        about={
                            isLayer
                                ? 'Only the theme below it stays'
                                : 'Adds what it changes to the theme that is on'
                        }
                        icon="PlusLargeIcon"
                        label={
                            isLayer
                                ? 'Take it off the top'
                                : 'Put it on top of the one that is on'
                        }
                        onPress={run(() => save(setLayer(id, !isLayer)))}
                    />
                )}
                <Row
                    about="To send it to somebody, or to keep it"
                    icon="CopyIcon"
                    label="Copy the theme"
                    onPress={run(() => copyTheme(saved))}
                />
                <Row
                    about="Gives the code to another app"
                    icon="ShareIcon"
                    label="Share the theme"
                    onPress={run(() => shareTheme(saved))}
                />
                <Row
                    icon="PaperPlusIcon"
                    label="Make a second one from it"
                    onPress={run(() =>
                        save(
                            doubleTheme(saved, theme).then(() =>
                                toast('Added a copy of the theme'),
                            ),
                        ),
                    )}
                />
                <Row
                    icon="TrashIcon"
                    label="Delete the theme"
                    onPress={run(() => askToDelete(saved, theme))}
                />
            </Design.TableRowGroup>
        </Sheet>
    )
}

/// ALL THEMES AT ONCE

const BackupKey = 'BACKUP'

function BackupMenu() {
    const run = (action: () => void) => () => {
        closeSheet(BackupKey)
        action()
    }
    return (
        <Sheet
            subtitle="A backup is one text with all your themes in it. To bring it back, copy that text, and tap on Add a copied theme."
            title="Backup"
        >
            <Design.TableRowGroup hasIcons>
                <Row
                    about="To paste it into a note or a message to yourself"
                    icon="CopyIcon"
                    label="Copy all themes"
                    onPress={run(copyBackup)}
                />
                <Row
                    about="Gives the text to another app"
                    icon="ShareIcon"
                    label="Share all themes"
                    onPress={run(shareBackup)}
                />
            </Design.TableRowGroup>
        </Sheet>
    )
}

/// EXAMPLES

function ExamplesPage({
    nav,
    onChoose,
}: {
    nav: Navigation
    onChoose(item: GalleryItem): void
}) {
    const getLook = useLooks(Examples)
    return (
        <Screen nav={nav} title="Examples">
            <Hint>
                These become themes of your own, so you can change everything in
                them. Their code has notes about how they work.
            </Hint>
            <Grid>
                {Examples.map(item => (
                    <GalleryCard
                        item={item}
                        key={item.name}
                        look={getLook(item)}
                        onPress={onChoose}
                    />
                ))}
            </Grid>
        </Screen>
    )
}
