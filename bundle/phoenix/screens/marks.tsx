import { useSyncExternalStore } from 'react'
import { channelOf } from '../discord/gateway'
import { findMessage } from '../discord/history'
import { semanticColor } from '../discord/tokens'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { esModule } from '../metro/table'
import { MessageStore, PresenceStore } from '../modules/stores'
import { callApp } from '../native/app'
import { parseColor } from '../native/color'
import { Image, Text } from '../native/components'
import { ThemeRoot, useLightTheme } from '../native/theme'
import { Guard } from '../render/guard'
import { createRoot } from '../render/reconciler'
import { At, patchable, Spot } from './spot'
import { pathOf, placeAtEnd, placeBeside } from './tree'
import { screensOn, watch } from './views'
import type { MessageRecord } from '../discord/history'
import type { Root } from '../render/reconciler'
import type { Place } from './spot'

/**
 * What plugins put on messages: a color behind a message, a line at its side, a word after its text and an icon after
 * the name of its author.
 *
 * In the other client Discord makes the row of a message in its own code, and asks a few of its functions on the way.
 * Plugins change the answers. Phoenix makes its rows in its core. So the modules here hold stand-ins for these
 * functions. Duskcord asks them about the messages that are on screen, and puts on Phoenix's rows what a plugin
 * answered differently. The app keeps the colors and follows the rows with them, see `MessageMark.kt`. The word and
 * the icon are views among Phoenix's own.
 *
 * While no plugin has a hand in one of the functions, nothing is asked and no message is followed.
 */

interface Highlight {
    backgroundColor?: unknown
    gutterColor?: unknown
}

interface ContentOptions {
    message: MessageRecord
    channel: unknown
    /** Whether the row has the picture and the name of the author, as the first one in a group has. */
    isFirst: boolean
    isInlineReplyPreview: boolean
    renderContentOnly: boolean
}

interface RoleIcon {
    /** The address of a picture, or a picture as React Native takes it. */
    source?: unknown
    size?: number
    name?: string
    alt?: string
}

interface Content {
    id: string
    content: string
    /** The word in brackets after the text of a message that was changed. */
    edited?: string
    /** The icon after the name of the author. */
    roleIcon?: RoleIcon
    attachments: unknown[]
}

interface RowManager {
    /** Draws messages again that changed in a way that Discord doesn't know of. */
    updateRows(options?: {
        updateMessageIds?: Iterable<string>
        isAnimated?: boolean
    }): void
}

type CreateHighlight = (options: {
    message: MessageRecord
}) => Highlight | undefined
type CreateContent = (options: ContentOptions) => Content | null | undefined
type UseRowManager = (options: { channelId: string }) => RowManager

// region Discord's functions

const highlightOriginal: CreateHighlight = () => undefined

const contentOriginal: CreateContent = ({ message }) => ({
    id: message.id,
    content: message.content,
    edited: message.isEdited() ? 'edited' : undefined,
    roleIcon: undefined,
    // Phoenix shows the files of a message itself
    attachments: [],
})

const manager: RowManager = {
    updateRows(options) {
        const ids = options?.updateMessageIds
        if (ids) for (const id of ids) asked.add(id)
        else askAll()
        settleSoon()
    },
}
const managerOriginal: UseRowManager = () => manager

let createHighlight = highlightOriginal
let createContent = contentOriginal
let useRowManager = managerOriginal

/** A patch came or went, so every message can have another answer. */
function patched() {
    askAll()
    settleSoon()
}

/** The module with the background of a message, which plugins find by the names of these two functions. */
export const HighlightModule = esModule(
    Object.defineProperties(
        {
            /** What a swipe on a message does. Phoenix has its own. */
            createSwipeActions: () => undefined,
        },
        {
            createBackgroundHighlight: patchable(
                () => createHighlight,
                next => {
                    createHighlight =
                        typeof next === 'function' ? next : highlightOriginal
                    patched()
                },
            ),
        },
    ) as {
        createSwipeActions(): undefined
        createBackgroundHighlight: CreateHighlight
    },
)

/** `modules/messages/native/renderer/createMessageContent.tsx` */
export const ContentModule = esModule(
    Object.defineProperties(
        {},
        {
            default: patchable(
                () => createContent,
                next => {
                    createContent =
                        typeof next === 'function' ? next : contentOriginal
                    patched()
                },
            ),
        },
    ) as { default: CreateContent },
)

/** `modules/messages/native/hooks/useRowManager.tsx` */
export const RowManagerModule = esModule(
    Object.defineProperties(
        {},
        {
            default: patchable(
                () => useRowManager,
                next => {
                    useRowManager =
                        typeof next === 'function' ? next : managerOriginal
                    patched()
                },
            ),
        },
    ) as { default: UseRowManager },
)

const isPatched = () =>
    createHighlight !== highlightOriginal || createContent !== contentOriginal

// endregion

// region What is on the messages

interface Mark {
    /** Colors as the app takes them, or null for none. */
    background: number | null
    edge: number | null
    label?: string
    icon?: RoleIcon
}

/** A view of Phoenix that shows a part of a message, by the name that Phoenix gives it. */
interface Part {
    view: number
    message: string
    /** Where the word or the icon goes, once there is one. */
    spot?: Spot
}

const ContentName = 'message.content:'
const AuthorName = 'message.author:'

/** The views with the text of a message, and the ones with the name of its author, by the view. */
const contents = new Map<number, Part>()
const authors = new Map<number, Part>()

/** What plugins put on messages. A message that left the screen keeps it, as it can come back any moment. */
const marks = new Map<string, Mark>()
/** More than this many marks are more than anyone scrolls through. The oldest ones off the screen go first. */
const MaxMarks = 500

/** The messages that plugins have to be asked about. */
const asked = new Set<string>()
let scheduled = false
/** What the app has, as text. */
let sent = '[]'
let told = false

const isOnScreen = (id: string) => {
    for (const part of contents.values()) if (part.message === id) return true
    return false
}

function askAll() {
    for (const part of contents.values()) asked.add(part.message)
    for (const id of marks.keys()) asked.add(id)
}

function fail(what: string, error: unknown) {
    hostLog(LogLevel.Error, `${what}: ${describe(error)}`)
}

/** Messages of the log for an error that would come again with every message. */
const failed = new Set<string>()

function safely<T>(what: string, run: () => T): T | undefined {
    try {
        return run()
    } catch (error) {
        if (!failed.has(what)) fail(what, error)
        failed.add(what)
        return undefined
    }
}

/** A color for the app. One that nobody sees is none. */
function colorOf(value: unknown): number | null {
    const color = parseColor(value)
    return color === undefined || color >>> 24 === 0 ? null : color
}

function markOf(message: MessageRecord): Mark | undefined {
    const highlight = safely(
        'A plugin failed on the background of a message',
        () => HighlightModule.createBackgroundHighlight({ message }),
    )
    const mark: Mark = {
        background: colorOf(highlight?.backgroundColor),
        edge: colorOf(highlight?.gutterColor),
    }

    if (createContent !== contentOriginal) {
        const options: ContentOptions = {
            message,
            channel: channelOf(message.channel_id),
            isFirst: [...authors.values()].some(
                part => part.message === message.id,
            ),
            isInlineReplyPreview: false,
            renderContentOnly: false,
        }
        const plain = contentOriginal(options)!
        const content = safely(
            'A plugin failed on the content of a message',
            () => ContentModule.default(options),
        )
        if (content?.edited && content.edited !== plain.edited)
            mark.label = String(content.edited)
        if (content?.roleIcon?.source) mark.icon = content.roleIcon
    }

    return mark.background !== null ||
        mark.edge !== null ||
        mark.label !== undefined ||
        mark.icon
        ? mark
        : undefined
}

function makeRoom() {
    for (const id of [...marks.keys()]) {
        if (marks.size <= MaxMarks) return
        if (!isOnScreen(id)) marks.delete(id)
    }
}

/** Tells the app the colors of every message that has one. */
function send() {
    const colors: [string, number | null, number | null][] = []
    for (const [id, { background, edge }] of marks)
        if (background !== null || edge !== null)
            colors.push([id, background, edge])

    const text = JSON.stringify(colors)
    if (text === sent) return
    sent = text
    callApp('styles.mark', colors)
}

function settle() {
    scheduled = false
    if (!isPatched()) {
        if (unwatch) leave()
        return
    }
    if (!unwatch) follow()

    for (const id of asked) {
        // Phoenix can show a message that nothing told Duskcord about. Plugins can't say anything of it.
        const message = findMessage(id)
        const mark = message && markOf(message)
        // To the end, as the one that was asked about last
        marks.delete(id)
        if (mark) marks.set(id, mark)
    }
    asked.clear()
    makeRoom()
    if (marks.size && !told) {
        told = true
        hostLog(
            LogLevel.Info,
            "A plugin changed the look of a message in Phoenix's chat for the first time",
        )
    }
    send()
    draw()
}

function settleSoon() {
    if (scheduled || !started) return
    scheduled = true
    queueMicrotask(settle)
}

// endregion

// region Words and icons

let root: Root | undefined
let drawn = 0
const drawListeners = new Set<() => void>()

function onDraw(listener: () => void) {
    drawListeners.add(listener)
    return () => void drawListeners.delete(listener)
}

function draw() {
    placeParts(contents, mark => mark.label !== undefined, afterText)
    placeParts(authors, mark => mark.icon !== undefined, afterName)
    drawn++
    if (!root) {
        root = createRoot('none')
        root.render(
            <ThemeRoot>
                <Marks />
            </ThemeRoot>,
        )
    }
    for (const listener of [...drawListeners]) listener()
}

/** The word of a plugin stands below the text. Discord's own "(edited)" stands in the text, which Phoenix draws. */
const afterText = (view: number) => placeAtEnd(pathOf(view))

const afterName = (view: number) => placeBeside(pathOf(view), 0, 'after')

/** Gives each part with a word or an icon a place for it, and lets go of the places that nothing needs. */
function placeParts(
    parts: ReadonlyMap<number, Part>,
    isNeeded: (mark: Mark) => boolean,
    place: (view: number) => Place,
) {
    for (const part of parts.values()) {
        const mark = marks.get(part.message)
        if (!mark || !isNeeded(mark)) {
            part.spot?.end()
            part.spot = undefined
        } else if (!part.spot) {
            const spot = new Spot(() => {
                if (part.spot === spot) spot.put([place(part.view)])
            })
            part.spot = spot
            spot.put([place(part.view)])
        }
    }
}

/** Lets plugins have the rows of an open chat, to draw some of them again. */
function Rows({ channelId }: { channelId: string }) {
    RowManagerModule.default({ channelId })
    return null
}

function Label({ text }: { text: string }) {
    return (
        <Text style={{ color: semanticColor('TEXT_MUTED'), fontSize: 11 }}>
            {`(${text})`}
        </Text>
    )
}

function Icon({ icon }: { icon: RoleIcon }) {
    const size = typeof icon.size === 'number' ? icon.size : 18
    const { source } = icon
    return (
        <Image
            accessibilityLabel={icon.alt ?? icon.name}
            source={typeof source === 'string' ? { uri: source } : source}
            style={{
                width: size,
                height: size,
                marginStart: 4,
                alignSelf: 'center',
            }}
        />
    )
}

function Marks() {
    useLightTheme()
    const draw = useSyncExternalStore(onDraw, () => drawn)

    /** The chats that the messages on screen are from. */
    const chats = new Set<string>()
    for (const part of contents.values()) {
        const message = findMessage(part.message)
        if (message) chats.add(message.channel_id)
    }

    const failedRows = (error: unknown) =>
        fail("A plugin failed on the rows of Phoenix's chat", error)
    return (
        <>
            {[...chats].map(id => (
                <Guard again={draw} failed={failedRows} key={id}>
                    <Rows channelId={id} />
                </Guard>
            ))}
            {[...contents.values()].map(part => {
                const label = marks.get(part.message)?.label
                if (label === undefined || !part.spot) return null
                return (
                    <At
                        direction="column"
                        key={`${part.view}:${part.message}`}
                        spot={part.spot}
                    >
                        <Label text={label} />
                    </At>
                )
            })}
            {[...authors.values()].map(part => {
                const icon = marks.get(part.message)?.icon
                if (!icon || !part.spot) return null
                return (
                    <At
                        direction="row"
                        key={`${part.view}:${part.message}`}
                        spot={part.spot}
                    >
                        <Icon icon={icon} />
                    </At>
                )
            })}
        </>
    )
}

// endregion

// region Following Phoenix's chat

let started = false
let unwatch: (() => void) | undefined

function partLeft(parts: Map<number, Part>, view: number) {
    const part = parts.get(view)
    if (!part) return

    part.spot?.end()
    part.spot = undefined
    parts.delete(view)
}

function allLeft() {
    for (const parts of [contents, authors])
        for (const view of [...parts.keys()]) partLeft(parts, view)
}

/** Follows the messages on screen from now on. */
function follow() {
    const stopWatching = watch({
        names: [`${ContentName}*`, `${AuthorName}*`],
        changed(view, name, came) {
            const isContent = name.startsWith(ContentName)
            const parts = isContent ? contents : authors
            partLeft(parts, view)
            if (!came) return

            const start = isContent ? ContentName : AuthorName
            const message = name.slice(start.length)
            parts.set(view, { view, message })
            asked.add(message)
        },
        settled: settleSoon,
        reset() {
            allLeft()
            settleSoon()
        },
        stopped: allLeft,
    })
    // A message that Duskcord learns of later, or that changed, and an author who is online another way
    const askAgain = () => {
        askAll()
        settleSoon()
    }
    const stores = [MessageStore, PresenceStore]
    for (const store of stores) store.addChangeListener(askAgain)
    unwatch = () => {
        stopWatching()
        for (const store of stores) store.removeChangeListener(askAgain)
    }
}

/** No plugin has a hand in it anymore, so Phoenix's messages are as Phoenix drew them. */
function leave() {
    unwatch?.()
    unwatch = undefined
    allLeft()
    marks.clear()
    asked.clear()
    send()
    draw()
}

/** Puts on Phoenix's messages what plugins say. Does nothing if scripts can't change Phoenix's screens. */
export function startMarks() {
    if (started || !screensOn()) return
    started = true
    settleSoon()
}

// endregion
