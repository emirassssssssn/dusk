import { Fragment } from 'react'
import { channelOf } from '../discord/gateway'
import { findMessage } from '../discord/history'
import { ActionSheetActionCreators, setPhoenixSheet } from '../discord/overlays'
import { describe } from '../env/console'
import { hostLog, hostNow, LogLevel } from '../host'
import { esModule } from '../metro/table'
import { ThemeRoot } from '../native/theme'
import { Guard } from '../render/guard'
import { createRoot } from '../render/reconciler'
import {
    forgetMenus,
    MenuName,
    menuLeft,
    menuShown,
    takesMenu,
    userHeld,
} from './menu-rows'
import { At, discord, Spot } from './spot'
import { pathOf, placeOfGroup, windowOf } from './tree'
import { below, dismiss, listen, note, screensOn, watch } from './views'
import type { ComponentType } from 'react'
import type { MessageRecord } from '../discord/history'

/**
 * The menu of a message, for plugins: what shows after the user holds a message.
 *
 * In the other client the menu is a sheet of React components, and a plugin adds its rows to what Discord's component
 * returns. Phoenix draws its menu from its core. So Duskcord draws a stand-in for Discord's component when Phoenix's
 * menu opens, with the message that the user held. The stand-in shows nothing of Phoenix's rows. What plugins add
 * to it shows below them, as more groups of Phoenix's menu.
 */

/** The start of the names of its rows, such as `message.actions.reply`. */
const RowPrefix = 'message.actions.'

/** Discord's name for the sheet, by which its code opens it. */
const SheetKey = 'MessageLongPressActionSheet'

/** The menu that opens this long after the user held a message is the one of that message. */
const FromHoldMs = 3000

/** How deep the rows are looked for in the menu. */
const MenuDepth = 12

interface MenuProps {
    message: MessageRecord
    channel?: unknown
}

/** Phoenix's own rows. They stand here so the menu has a list of groups, as plugins look for one to add to. */
function PhoenixRows() {
    return null
}

/** Discord's component for the menu, `modules/messages/native/long_press/LongPressMessageActionSheet.tsx`. */
function LongPressMessageActionSheet(_props: MenuProps) {
    return <Fragment>{[<PhoenixRows key="phoenix" />]}</Fragment>
}

export const MessageMenuModule = esModule({
    default: LongPressMessageActionSheet as ComponentType<any>,
})

function fail(what: string, error: unknown) {
    hostLog(LogLevel.Error, `${what}: ${describe(error)}`)
}

/** One menu that Phoenix shows. */
class MessageMenu {
    readonly key = SheetKey
    private readonly root = createRoot('none')
    private readonly spot = new Spot(() => {
        if (menus.get(this.view) === this) this.place()
    })

    constructor(readonly view: number) {}

    /** Draws the component of the menu, with what plugins made of it. */
    open(Sheet: ComponentType<any>, props: object) {
        if (menus.get(this.view) !== this) return

        this.place()
        this.root.render(
            <ThemeRoot>
                <At direction="column" spot={this.spot}>
                    <Guard
                        again={false}
                        failed={error =>
                            fail(
                                'A plugin failed in the menu of a message, which stays as Phoenix has it',
                                error,
                            )
                        }
                    >
                        {discord(Sheet, props)}
                    </Guard>
                </At>
            </ThemeRoot>,
        )
    }

    /** A plugin closes the menu, as Discord's own rows do after a press. */
    close() {
        const window = windowOf(pathOf(this.view))
        if (!window || !dismiss(window.id, window.name ?? null))
            hostLog(
                LogLevel.Warn,
                "Duskcord couldn't close Phoenix's menu of a message for a plugin",
            )
    }

    private place() {
        const menu = below(this.view, MenuDepth)
        this.spot.put([
            placeOfGroup(menu, view => !!view.name?.startsWith(RowPrefix)),
        ])
    }

    end() {
        try {
            this.root.unmount()
        } catch (error) {
            fail(
                "Duskcord couldn't end what it drew for a message's menu",
                error,
            )
        }
        this.spot.end()
    }
}

const menus = new Map<number, MessageMenu>()

/** The message that the user held last. */
let held: { id: string; at: number } | undefined
let toldStructure = false

function opened(view: number) {
    if (menus.has(view)) return

    if (!toldStructure) {
        // Once, so the log tells how this Discord builds its menu when a plugin's rows show at a wrong place
        toldStructure = true
        note(view, 'message-menu')
    }
    if (takesMenu(view)) return

    const id = held && hostNow() - held.at <= FromHoldMs ? held.id : undefined
    held = undefined
    if (id !== undefined) menuShown(view, id)
    // Without the message a plugin could only do wrong things, such as copy an empty text
    const message = id === undefined ? undefined : findMessage(id)
    if (!message) return

    const menu = new MessageMenu(view)
    menus.set(view, menu)
    setPhoenixSheet(menu)
    // As Discord's own code opens it, so a patch on this function sees the menu as well
    ActionSheetActionCreators.openLazy(
        Promise.resolve(MessageMenuModule),
        SheetKey,
        { message, channel: channelOf(message.channel_id) },
    )
}

function left(view: number) {
    menuLeft(view)

    const menu = menus.get(view)
    if (!menu) return

    menus.delete(view)
    menu.end()
    setPhoenixSheet([...menus.values()].pop())
}

function allLeft() {
    for (const view of [...menus.keys()]) left(view)
    forgetMenus()
}

let started = false

/** Follows Phoenix's menu of a message. Does nothing if scripts can't change Phoenix's screens. */
export function startMessageMenu() {
    if (started || !screensOn()) return
    started = true

    listen([{ kind: 'rowLongPress' }], event => {
        userHeld()
        const { message } = event.data
        held =
            typeof message === 'string'
                ? { id: message, at: hostNow() }
                : undefined
    })
    watch({
        names: [MenuName],
        changed(view, _name, came) {
            if (came) opened(view)
            else left(view)
        },
        reset: allLeft,
        stopped: allLeft,
    })
}
