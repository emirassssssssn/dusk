import { useDeferredValue, useMemo, useState } from 'react'
import { getBlockNames, getValues } from '../language/edit'
import { AppPlaces, Controls } from '../studio/places'
import CodePage from './CodePage'
import { Banner, IconButton, Tabs } from './kit'
import { getName, useEditor, useHistory, useLatest } from './model'
import { Screen } from './navigation'
import { countPlaceChanges, readChanges } from './PlacePage'
import { Preview, readLook } from './preview'
import BasicsTab from './studio/BasicsTab'
import ChatTab from './studio/ChatTab'
import ColorsTab from './studio/ColorsTab'
import ExpertTab from './studio/ExpertTab'
import IconsTab from './studio/IconsTab'
import { AppTab, ControlsTab } from './studio/PlacesTab'
import ShapeTab from './studio/ShapeTab'
import TextTab from './studio/TextTab'
import type { ComponentType } from 'react'
import type { Editor } from './model'
import type { Navigation } from './navigation'

/** What each part of the Studio gets. */
export interface TabProps {
    editor: Editor
    id: string
    nav: Navigation
}

const Parts: Record<string, { icon: string; Tab: ComponentType<TabProps> }> = {
    Basics: { icon: 'SettingsIcon', Tab: BasicsTab },
    Colors: { icon: 'PaintPaletteIcon', Tab: ColorsTab },
    Fonts: { icon: 'LettersIcon', Tab: TextTab },
    Shape: { icon: 'GridSquareIcon', Tab: ShapeTab },
    Icons: { icon: 'StarIcon', Tab: IconsTab },
    Chat: { icon: 'ChatIcon', Tab: ChatTab },
    App: { icon: 'MobilePhoneIcon', Tab: AppTab },
    Controls: { icon: 'CircleCheckIcon', Tab: ControlsTab },
    Expert: { icon: 'WrenchIcon', Tab: ExpertTab },
}
const PartNames = Object.keys(Parts)
const PartIcons = Object.fromEntries(
    PartNames.map(name => [name, Parts[name]!.icon]),
)

/** The blocks of theme code that each tab is about. */
const TabBlocks: Readonly<Record<string, readonly string[]>> = {
    Basics: ['palette'],
    Colors: ['colors', 'raw'],
    Fonts: ['text'],
    Shape: ['corners', 'layout', 'sizes'],
    Icons: ['icons'],
    Chat: ['chat'],
}

/** The tabs in which a theme changes something. */
export function findChangedTabs(code: string): string[] {
    const hasBlock = (name: string) =>
        Object.keys(getValues(code, [[name]])).length > 0 ||
        getBlockNames(code, [[name]]).length > 0
    const tabs = Object.keys(TabBlocks).filter(tab =>
        TabBlocks[tab]!.some(hasBlock),
    )

    const { colors, files } = readChanges(code)
    const hasPlace = (places: typeof AppPlaces) =>
        places.some(place => countPlaceChanges(place, colors, files) > 0)
    if (files.length || colors.size) {
        if (hasPlace(AppPlaces)) tabs.push('App')
        if (hasPlace(Controls)) tabs.push('Controls')
    }
    return tabs
}

/**
 * The Theme Studio: everything about one theme, without any code.
 *
 * A picture of the theme stays at the top, so every change shows at once, also while the theme is off.
 */
export default function StudioPage({
    id,
    nav,
}: {
    id: string
    nav: Navigation
}) {
    const editor = useEditor(id)
    const [part, setPart] = useState(PartNames[0]!)
    const choose = useLatest(setPart)
    // The tabs answer at once, and what is below them follows
    const shown = useDeferredValue(part)
    const code = editor?.code
    const changed = useMemo(
        () => (code === undefined ? [] : findChangedTabs(code)),
        [code],
    )
    if (!editor) return null

    const { theme } = editor
    const { Tab } = Parts[shown]!
    return (
        <Screen
            actions={<Steps id={id} />}
            nav={nav}
            part={shown}
            title={getName(theme)}
            top={
                <>
                    <Preview look={readLook(theme)} />
                    <Tabs
                        chosen={part}
                        icons={PartIcons}
                        marked={changed}
                        names={PartNames}
                        onPress={choose}
                    />
                </>
            }
        >
            <Problems editor={editor} id={id} nav={nav} />
            <Tab editor={editor} id={id} nav={nav} />
        </Screen>
    )
}

/** What is wrong with the theme, as somebody who writes no code never sees the page for it. */
function Problems({ editor, id, nav }: TabProps) {
    const { problems } = editor.theme
    if (!problems.length) return null

    const mistakes = problems.filter(({ isWarning }) => !isWarning)
    const { message } = (mistakes[0] ?? problems[0])!
    const first = /[.?!]$/.test(message) ? message : `${message}.`
    const others = problems.length - 1
    return (
        <Banner
            actions={[
                {
                    text: 'Show in the code',
                    onPress: () =>
                        nav.open(nav => <CodePage id={id} nav={nav} />),
                },
            ]}
            icon="WarningIcon"
            text={others ? `${first} And ${others} more.` : first}
            title={
                mistakes.length
                    ? `${mistakes.length === 1 ? '1 mistake' : `${mistakes.length} mistakes`} in the theme`
                    : 'Something to look at'
            }
            tone={mistakes.length ? 'danger' : 'warning'}
        />
    )
}

/** One step back, and forward again. */
function Steps({ id }: { id: string }) {
    const { canRedo, canUndo, redo, undo } = useHistory(id)
    return (
        <>
            <IconButton
                disabled={!canUndo}
                icon="UndoIcon"
                label="Undo"
                onPress={undo}
            />
            <IconButton
                disabled={!canRedo}
                icon="RedoIcon"
                label="Redo"
                onPress={redo}
            />
        </>
    )
}
