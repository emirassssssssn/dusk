import {
    createContext,
    useContext,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
} from 'react'
import { onGatewayReady } from '../discord/gateway'
import { semanticColor } from '../discord/tokens'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { esModule } from '../metro/table'
import { callApp } from '../native/app'
import { Pressable } from '../native/components'
import { ThemeRoot, useLightTheme } from '../native/theme'
import { Guard } from '../render/guard'
import { createRoot } from '../render/reconciler'
import {
    chatInUse,
    chatOfNewBar,
    chatPressed,
    chatsConnected,
    lookAtMessages,
} from './bar-chat'
import { chatShows, onChannelHint } from './channel'
import { setDraft } from './drafts'
import { startRows } from './rows'
import { At, discord, Spot } from './spot'
import {
    isOneScreen,
    meetingPoint,
    ownerOf,
    pathOf,
    placeBeside,
    placeInside,
    wrapperIndex,
} from './tree'
import {
    focusBox,
    hide,
    listen,
    note,
    press,
    screensOn,
    setText,
    textOf,
    viewsNamed,
    watch,
} from './views'
import type { ComponentType, Ref, RefObject } from 'react'
import type { Place } from './spot'
import type { ViewInfo } from './views'

/**
 * The chat bar of Phoenix, for plugins.
 *
 * In the other client the chat bar is a tree of React components of Discord, and a plugin changes it there: it puts
 * its own component around one of Discord's, leaves one out, or adds a button. Phoenix draws its bar from its core,
 * without React. So Duskcord runs a small React tree for every chat bar that Phoenix shows, made of stand-ins for
 * Discord's components, at the paths where plugins look for them. The code of a plugin runs on these unchanged.
 *
 * A stand-in for a part that Phoenix draws itself shows nothing. It only tells that the part is in the tree. When a
 * plugin leaves it out, the app hides Phoenix's view. What a plugin adds is drawn by Duskcord and put among Phoenix's
 * views, see `Surface.setPlace`.
 */

/** The names that Discord gave the views of Phoenix's chat bar. */
const Names = {
    input: 'composer',
    container: 'chat-input-container',
    bars: 'chat-input-bars',
    attach: 'composer.attachments',
    gift: 'composer.gift',
    emoji: 'composer.expressions',
    apps: 'composer.apps',
    send: 'send',
    voice: 'Record Voice Message',
} as const

/** The views of Phoenix that a stand-in answers for. A plugin that leaves the stand-in out hides the view. */
const Ownable: readonly string[] = [Names.attach, Names.gift, Names.apps]

/** What a chat bar gives its parts about the channel. Phoenix tells no more than which one it is. */
interface Channel {
    id: string
}

/** The message box calls this after every change of the text. */
interface CounterHandle {
    onMessageLengthChanged?(length: number): void
}

/** The message box calls this when the user starts to write, and when the text is gone. */
interface SideHandle {
    onDismissActions?(isFocused?: boolean): void
    onShowActions?(isFocused?: boolean): void
}

/** What Discord's message box lets other code do with it, as far as plugins use it. */
interface TextBox {
    getText(): string
    setText(text: string): void
    /** Writes at the caret, in place of what is marked. With `start`, in place of everything from there to the caret. */
    insertText(text: string, start?: number | null, hasSpace?: boolean): void
    openSystemKeyboard(): void
    dismissKeyboard(): void
}

/** Every bar on the screen, with its message box and the views around that. */
type Boxes = ReadonlyArray<readonly [bar: Composer, path: readonly ViewInfo[]]>

/** What a press on a button beside the message box does, by Discord's own numbers. */
const ActionType = { AllPhotos: 4, Camera: 5 }

const composers = new Map<number, Composer>()
let draws = 0
let toldStructure = false

function fail(what: string, error: unknown) {
    hostLog(LogLevel.Error, `${what}: ${describe(error)}`)
}

/** One chat bar that Phoenix shows, by its message box. */
class Composer {
    /** Beside the message box, where plugins put their buttons. */
    readonly buttons: Spot
    /** Over the corner of the bar, for a counter. */
    readonly accessory: Spot
    /** Above the message box, where Discord has its bar for replies. */
    readonly bars: Spot

    /** The chat that the bar is for, as far as Duskcord can tell. */
    readonly chat
    text: string
    /** Whether the whole tree is there, so no plugin failed in it. Only then its stand-ins say what shows. */
    drawn = false
    /** Whether Phoenix shows its button for files. */
    canUpload = false

    /** Where the caret is, or what is marked, once Phoenix told. */
    caret: { start: number; end: number } | undefined
    readonly boxRef: RefObject<TextBox> = { current: this.createBox() }

    private readonly root = createRoot('none')
    private readonly claims = new Map<string, number>()
    private readonly textListeners = new Set<(text: string) => void>()

    constructor(readonly input: number) {
        this.text = textOf(input) ?? ''
        this.chat = chatOfNewBar(input)
        this.chat.changed = before => this.channelChanged(before)

        const again = () => {
            if (composers.get(this.input) === this) this.place()
        }
        this.buttons = new Spot(again)
        this.accessory = new Spot(again)
        this.bars = new Spot(again)
    }

    get channel(): Channel {
        return { id: this.chat.channel }
    }

    private get spots(): readonly Spot[] {
        return [this.buttons, this.accessory, this.bars]
    }

    /** Phoenix's views changed, so a place that it refused before may be one now. */
    forgive() {
        for (const spot of this.spots) spot.forgive()
    }

    draw() {
        try {
            this.root.render(<ComposerTree composer={this} draw={++draws} />)
        } catch (error) {
            fail("Duskcord couldn't draw for Phoenix's chat bar", error)
        }
    }

    close() {
        tellDraft(this.channel.id)
        try {
            this.root.unmount()
        } catch (error) {
            fail(
                "Duskcord couldn't end what it drew for Phoenix's chat bar",
                error,
            )
        }
        for (const spot of this.spots) spot.end()
    }

    // region What the stand-ins tell

    /** A stand-in for the view of Phoenix with this name is in the tree. Returns a function for when it leaves. */
    claim(name: string): () => void {
        this.claims.set(name, (this.claims.get(name) ?? 0) + 1)
        scheduleHides()
        return () => {
            this.claims.set(name, (this.claims.get(name) ?? 1) - 1)
            scheduleHides()
        }
    }

    claimed(name: string): boolean {
        return (this.claims.get(name) ?? 0) > 0
    }

    /** Hears the text of the message box, now and after every change. */
    onText(listener: (text: string) => void): () => void {
        this.textListeners.add(listener)
        listener(this.text)
        return () => void this.textListeners.delete(listener)
    }

    private createBox(): TextBox {
        return {
            getText: () => this.text,
            setText: text => this.write(text, text.length),
            insertText: (text, start, hasSpace = true) => {
                const before = this.text
                const { length } = before
                const caret = this.caret ?? { start: length, end: length }
                const from = Math.min(start ?? caret.start, length)
                const to = Math.min(Math.max(caret.end, from), length)

                const after = before.slice(to)
                const added =
                    hasSpace && !after.startsWith(' ') ? `${text} ` : text
                this.write(
                    before.slice(0, from) + added + after,
                    from + added.length,
                )
            },
            openSystemKeyboard: () => void focusBox(this.input),
            dismissKeyboard: () => void callApp('hideKeyboard'),
        }
    }

    /** Puts a text into Phoenix's message box. Nothing tells of it, as the app only tells what the user types. */
    private write(text: string, caret: number) {
        if (!setText(this.input, text, caret)) return
        this.caret = { start: caret, end: caret }
        this.setText(text)
    }

    /** Presses a button of Phoenix in this bar. */
    press(name: string) {
        const path = pathOf(this.input)
        const view = this.nearest([name], path, this.boxes(path))?.path[0]
        if (view) press(view.id, name)
    }

    /** The text in the message box changed. `byCore` says that Phoenix wrote it, also into a chat below another one. */
    setText(text: string, byCore = false) {
        const isNew = text !== this.text
        // Phoenix's box can tell such a text again, as if the user typed it
        if (isNew && !byCore) this.chat.use()
        tellChat()
        if (!isNew) return

        this.text = text
        tellDraft(this.channel.id)
        for (const listener of [...this.textListeners])
            try {
                listener(text)
            } catch (error) {
                fail('A plugin failed on the text of the message box', error)
            }
    }

    private channelChanged(before: string) {
        tellDraft(before)
        tellDraft(this.channel.id)
        tellChat()
        this.draw()
    }

    // endregion

    // region Where the views of plugins go

    /** Looks where Phoenix has the parts of this bar, and puts the views of plugins there. */
    place() {
        const path = pathOf(this.input)
        if (!path.length) return

        const container = path.findIndex(view => view.name === Names.container)
        if (!toldStructure) {
            // Once, so the log tells how this Discord builds its bar when a plugin shows at a wrong place. From the
            // view around the bar, as Discord puts parts of the bar beside its container.
            toldStructure = true
            const from =
                container === -1
                    ? path[0]!
                    : (path[container + 1] ?? path[container]!)
            note(from.id, 'composer')
        }

        const boxes = this.boxes(path)
        const canUpload =
            this.nearest([Names.attach], path, boxes) !== undefined
        if (canUpload !== this.canUpload) {
            this.canUpload = canUpload
            this.draw()
        }

        this.buttons.put(this.buttonPlaces(path, container, boxes))
        this.accessory.put(
            container === -1 ? [] : [placeInside(path[container]!, 'end')],
        )
        this.bars.put(this.barPlaces(path, container, boxes))
    }

    /** The message box of every bar with the views around it. */
    private boxes(path: readonly ViewInfo[]): Boxes {
        return [...composers.values()].map(
            bar => [bar, bar === this ? path : pathOf(bar.input)] as const,
        )
    }

    /**
     * The view of this bar with one of the names: the one whose first common view around both is the closest to the
     * message box. Another chat that Phoenix keeps under this one has such views too, which are nearer to its own box.
     */
    private nearest(
        names: readonly string[],
        path: readonly ViewInfo[],
        boxes: Boxes,
    ) {
        let best:
            | { path: ViewInfo[]; meet: { a: number; b: number } }
            | undefined

        for (const name of names)
            for (const id of viewsNamed(name)) {
                const other = pathOf(id)
                const meet = meetingPoint(path, other)
                if (!meet || (best && meet.a >= best.meet.a)) continue
                if (!isOneScreen(path, other, meet)) continue
                if (ownerOf(other, boxes)?.owner === this)
                    best = { path: other, meet }
            }
        return best
    }

    private buttonPlaces(
        path: readonly ViewInfo[],
        container: number,
        boxes: Boxes,
    ): Place[] {
        const places: Place[] = []
        const inBar = (steps: number) => container === -1 || steps <= container

        // Between the frame of the message box and the button that sends, where a button takes its room from the frame
        const send = this.nearest([Names.send, Names.voice], path, boxes)
        if (send && send.meet.a > 0 && inBar(send.meet.a))
            places.push(placeBeside(path, send.meet.a - 1, 'after'))

        // In the frame, before the button for emojis
        const emoji = this.nearest([Names.emoji], path, boxes)
        if (emoji && inBar(emoji.meet.a))
            places.push(
                placeBeside(emoji.path, wrapperIndex(emoji.path), 'before'),
            )

        return places
    }

    private barPlaces(
        path: readonly ViewInfo[],
        container: number,
        boxes: Boxes,
    ): Place[] {
        const places: Place[] = []

        const bars = this.nearest([Names.bars], path, boxes)
        if (bars?.path[0]) places.push(placeInside(bars.path[0], 'start'))
        // Above the row with the message box
        if (container > 0)
            places.push(placeBeside(path, container - 1, 'before'))

        return places
    }

    // endregion
}

// region Hidden views

const hideOwner = {}
let hidesScheduled = false

/** Hides the views of Phoenix whose stand-in a plugin left out. */
function settleHides() {
    hidesScheduled = false
    // Without a bar on screen the views stay as they were, so the next bar comes without a flicker
    if (!composers.size) return

    const drawn = [...composers.values()].filter(composer => composer.drawn)
    const leftOut = drawn.length
        ? Ownable.filter(
              name => !drawn.some(composer => composer.claimed(name)),
          )
        : []
    hide(
        hideOwner,
        leftOut.map(name => ({ name })),
    )
}

function scheduleHides() {
    if (hidesScheduled) return
    hidesScheduled = true
    queueMicrotask(settleHides)
}

// endregion

// region The stand-ins

const Bar = createContext<Composer | null>(null)

/** A view that Phoenix draws itself. While this is in the tree the view shows. */
function Own({ name }: { name: string }) {
    const composer = useContext(Bar)
    useLayoutEffect(() => composer?.claim(name), [composer, name])
    return null
}

interface ChatInputProps {
    channel: Channel
    /** Only set on the page that creates a thread, which Phoenix doesn't tell apart. */
    threadCreationCallback?: unknown
}

/**
 * Tells a part of the bar about the text of the message box: after every change, and when a plugin put another part
 * in its place. Returns the ref for the part.
 */
function useTold<Handle>(
    composer: Composer | null,
    tell: (handle: Handle, text: string) => void,
) {
    const ref = useRef<Handle>(null)
    const told = useRef<Handle | null>(null)
    const latest = useRef(tell)
    latest.current = tell

    useEffect(
        () =>
            composer?.onText(text => {
                told.current = ref.current
                if (ref.current) latest.current(ref.current, text)
            }),
        [composer],
    )
    useEffect(() => {
        if (!composer || ref.current === told.current) return
        told.current = ref.current
        if (ref.current) latest.current(ref.current, composer.text)
    })
    return ref
}

function tellSide(side: SideHandle, text: string) {
    if (text) side.onDismissActions?.(true)
    else side.onShowActions?.(true)
}

function ChatInput({ channel }: ChatInputProps) {
    const composer = useContext(Bar)
    const counter = useTold<CounterHandle>(composer, (handle, text) =>
        handle.onMessageLengthChanged?.(text.length),
    )
    const actions = useTold<SideHandle>(composer, tellSide)

    if (!composer) return null

    return (
        <>
            <At direction="column" spot={composer.bars}>
                {discord(Parts.ContextBar.default, {
                    channel,
                    pendingEdit: null,
                })}
            </At>
            <At direction="row" spot={composer.buttons}>
                {discord(Parts.Actions.default, {
                    ref: actions,
                    channel,
                    chatInputRef: composer.boxRef,
                    canUpload: composer.canUpload,
                    canStartThreads: false,
                    canPostPolls: false,
                    isAppLauncherEnabled: false,
                    // Phoenix has photos, the camera and files behind one button
                    onPressAction(_event: unknown, type: unknown) {
                        if (
                            type === ActionType.AllPhotos ||
                            type === ActionType.Camera
                        )
                            composer.press(Names.attach)
                    },
                    onPollsPress() {},
                    onAttachPress: () => composer.press(Names.attach),
                })}
            </At>
            <At direction="column" spot={composer.accessory}>
                {discord(Parts.CharCounter.default, { ref: counter })}
            </At>
        </>
    )
}

/** The bar above the message box for replies and edits. Phoenix draws its own. */
function ChatInputContextBar(_props: {
    channel?: Channel
    pendingEdit?: unknown
}) {
    return null
}

/** The buttons of Discord beside the message box. */
function ChatInputActions({ channel }: { channel: Channel }) {
    return (
        <>
            <Own name={Names.attach} />
            {discord(Parts.GiftOrThread.default, {
                channel,
                shouldShowThread: false,
            })}
            {discord(Parts.Apps.default, { channel })}
        </>
    )
}

function ChatInputActionButtonGiftOrThread(_props: {
    channel?: Channel
    shouldShowThread?: boolean
}) {
    return <Own name={Names.gift} />
}

function ChatInputActionButtonApps(_props: { channel?: Channel }) {
    return <Own name={Names.apps} />
}

/** Discord's counter, which only shows near the limit. Phoenix draws its own. */
function ChatInputCharCounter({
    ref,
}: {
    ref?: Ref<CounterHandle>
    style?: unknown
}) {
    useImperativeHandle(ref, () => ({ onMessageLengthChanged() {} }), [])
    return null
}

interface ButtonProps {
    accessibilityLabel?: string
    disabled?: boolean
    IconComponent?: ComponentType<{ style?: unknown }>
    onPress?: () => void
    style?: unknown
}

const ButtonSize = 32
const IconSize = 20

/** A round button of the chat bar, as plugins add one. It gives its icon the size and the color. */
function ChatInputActionButton({
    accessibilityLabel,
    disabled,
    IconComponent,
    onPress,
    style,
}: ButtonProps) {
    useLightTheme()

    return (
        <Pressable
            accessibilityLabel={accessibilityLabel}
            accessibilityRole="button"
            disabled={!!disabled}
            onPress={onPress}
            style={[
                {
                    width: ButtonSize,
                    height: ButtonSize,
                    borderRadius: ButtonSize / 2,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: disabled ? 0.5 : 1,
                },
                style,
            ]}
        >
            {IconComponent && (
                <IconComponent
                    style={{
                        width: IconSize,
                        height: IconSize,
                        tintColor: semanticColor(
                            'CHAT_INPUT_ACTION_BUTTON_ICON_DEFAULT_TINT',
                        ),
                    }}
                />
            )}
        </Pressable>
    )
}

/** The longest message that Discord takes. Phoenix doesn't tell whether the user has Nitro, which doubles it. */
const MaxLength = 2000

/**
 * What Discord's modules of the chat bar export, by the paths of their source files, see `modules/screens.ts`.
 * A parent reads the component of a part from here at every draw, as Discord's own code does, so a patch on the
 * export counts.
 */
export const Parts = {
    ChatInput: esModule({ default: ChatInput }),
    ContextBar: esModule({ default: ChatInputContextBar }),
    Actions: esModule({ default: ChatInputActions }),
    GiftOrThread: esModule({ default: ChatInputActionButtonGiftOrThread }),
    Apps: esModule({ default: ChatInputActionButtonApps }),
    Button: esModule({ default: ChatInputActionButton }),
    CharCounter: esModule({ default: ChatInputCharCounter }),
    MaxLength: esModule({
        default: () => MaxLength,
        getMaxMessageLength: () => MaxLength,
    }),
}

// endregion

// region The tree of one bar

/** The last part of the tree, which React takes away with the rest when a plugin fails. */
function Drawn({ composer }: { composer: Composer }) {
    useLayoutEffect(() => {
        composer.drawn = true
        scheduleHides()
        return () => {
            composer.drawn = false
            scheduleHides()
        }
    })
    return null
}

/** Makes the element below the guard, as the hooks of plugins run where that happens. */
function Chat({ composer }: { composer: Composer }) {
    return (
        <>
            {discord(Parts.ChatInput.default, {
                channel: { ...composer.channel },
            })}
            <Drawn composer={composer} />
        </>
    )
}

/**
 * `draw` counts the draws. Each one hands the parts a new channel object, so every part is drawn again and asks the
 * hooks of the plugins again, also a part that a plugin keeps from drawing for the same props. A plugin that failed
 * may have stopped by then, so each one is another try.
 */
function ComposerTree({
    composer,
    draw,
}: {
    composer: Composer
    draw: number
}) {
    return (
        <ThemeRoot>
            <Bar.Provider value={composer}>
                <Guard
                    again={draw}
                    failed={error =>
                        fail(
                            "A plugin failed in Phoenix's chat bar, which stays Discord's own",
                            error,
                        )
                    }
                >
                    <Chat composer={composer} />
                </Guard>
            </Bar.Provider>
        </ThemeRoot>
    )
}

// endregion

// region The bars on screen

function open(input: number) {
    if (composers.has(input)) return

    const composer = new Composer(input)
    composers.set(input, composer)
    tellDraft(composer.channel.id)
    tellChat()
    composer.draw()
}

function close(input: number) {
    const composer = composers.get(input)
    if (!composer) return

    composers.delete(input)
    composer.chat.leave()
    composer.close()
    tellChat()
}

function closeAll() {
    for (const input of [...composers.keys()]) close(input)
}

/** The bar that the user used last, of all or of those with one channel. */
function lastUsed(channel?: string): Composer | undefined {
    let last: Composer | undefined
    for (const composer of composers.values())
        if (
            (channel === undefined || composer.channel.id === channel) &&
            (!last || composer.chat.used > last.chat.used)
        )
            last = composer
    return last
}

/**
 * Tells the text in the message box of a channel: the one of its bar. Two bars can have one channel, such as two
 * chats whose channel nothing told yet. Then the text of the bar that the user used last counts.
 */
function tellDraft(channel: string) {
    setDraft(channel, lastUsed(channel)?.text ?? '')
}

/** Tells which chat the user is in. */
const tellChat = () => chatShows(chatInUse())

/** Looks at the messages on the screen, which tell the chats. */
function look() {
    lookAtMessages()
    tellChat()
}

let started = false

/** Follows the chat bars that Phoenix shows. Does nothing if scripts can't change Phoenix's screens. */
export function startComposers() {
    if (started || !screensOn()) return
    started = true

    listen([{ kind: 'changeText' }, { kind: 'selectionChange' }], event => {
        const composer = composers.get(event.id)
        if (!composer) return

        const { text, start, end, core } = event.data
        if (event.kind === 'changeText') {
            if (typeof text !== 'string') return
            // Phoenix wrote it, such as the text of a message to edit. Nothing told where the caret is in it.
            if (core === true && text !== composer.text)
                composer.caret = undefined
            composer.setText(text, core === true)
        } else if (typeof start === 'number' && typeof end === 'number')
            composer.caret = { start, end }
    })

    let changed = false
    watch({
        names: Object.values(Names),
        changed(id, name, came) {
            changed = true
            if (name !== Names.input) return
            if (came) open(id)
            else close(id)
        },
        settled() {
            for (const composer of composers.values()) {
                if (changed) composer.forgive()
                composer.place()
            }
            changed = false
            look()
        },
        reset: closeAll,
        stopped: closeAll,
    })
    startRows(look)

    onChannelHint((kind, id) => {
        if (kind !== 'press') return lastUsed()?.chat.hint(kind, id)
        chatPressed(id)
        tellChat()
    })
    onGatewayReady(chatsConnected)
}

/**
 * Draws every bar again, so its parts ask the hooks of the plugins again. For when a plugin started or stopped:
 * in the other client Discord draws its bar often enough by itself.
 */
export function redrawComposers() {
    for (const composer of composers.values()) composer.draw()
}

// endregion
