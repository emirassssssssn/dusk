// That Phoenix opens the menu of a message when it gets a double tap as a long press, and that the menu does its work
// hidden, comes from Sunbird (https://github.com/sunbird-tools/sunbird,
// crates/runtime-mobile/src/patches/double_tap.rs), Copyright (C) 2026 Sunbird contributors, licensed under the
// EUPL-1.2. Duskcord distributes it under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

import { describe } from '../env/console'
import { hostLog, hostNow, LogLevel } from '../host'
import { appText, callApp } from '../native/app'
import { pathOf, windowOf } from './tree'
import { below, decide, dismiss, hide, passTap, press } from './views'

/**
 * Starts a reply or an edit for scripts, from Phoenix's menu of the message.
 *
 * In the other client Discord's code can start both at any time. In Phoenix they start in the core, and the way in
 * is the menu that shows after the user holds a message. No script can open that menu by itself. After a double tap
 * on a message it can: the app hands the same touch to the core as if the user had held the message, see
 * `PhoenixScreens.passTap`. The menu comes hidden then. Duskcord presses a row of it, and Phoenix takes the menu
 * away, as after a press of the user.
 */

/** The name that Phoenix gives its menu of a message. */
export const MenuName = 'message.actions.root'

/** The rows that scripts can use, and what the user reads if Phoenix's menu has no such row. */
const Rows = {
    reply: {
        name: 'message.actions.reply',
        missing: () =>
            appText(
                "You can't reply to this message",
                'Bu mesaja yanıt veremezsin',
            ),
    },
    edit: {
        name: 'message.actions.edit',
        missing: () =>
            appText("You can't edit this message", 'Bu mesajı düzenleyemezsin'),
    },
}

export type MenuRow = keyof typeof Rows

/** How deep the rows are looked for in the menu. */
const MenuDepth = 12
/** How long the app keeps a double tap, see `PhoenixScreens.TAP_MS`. */
const TapMs = 3000
/** How long Phoenix has to open the menu. */
const OpenMs = 2000
/** How long the menu waits hidden for Duskcord, which looks at it right away. After that it shows by itself. */
const HoldMs = 1500
/** How long Phoenix has to take the menu away after Duskcord pressed a row of it. */
const PressedMs = 2500

/** A menu that opens hidden, for the message that was double tapped. */
interface Hidden {
    readonly message: string
    /** Runs once the menu is there. */
    readonly opened: (menu: Hidden) => void
    /** Phoenix's view of it, after it came. */
    view?: number
    /** Whether Duskcord is through with it: it pressed a row, or it closes the menu. */
    done: boolean
    timer?: ReturnType<typeof setTimeout>
}

const owner = {}
let tap: { list: number; message: string; at: number } | undefined
let hidden: Hidden | undefined
/** The menus that the user opened, with the message of each. */
const shown = new Map<number, string>()

function warn(text: string) {
    hostLog(LogLevel.Warn, text)
}

const rowIn = (view: number, row: MenuRow) =>
    below(view, MenuDepth).find(({ name }) => name === Rows[row].name)

/** The next menu that Phoenix opens is the user's again, and shows. */
function end() {
    if (!hidden) return

    clearTimeout(hidden.timer)
    hidden = undefined
    hide(owner, [])
}

function open(message: string, opened: Hidden['opened']): boolean {
    if (hidden || tap?.message !== message || hostNow() - tap.at > TapMs)
        return false

    hide(owner, [{ name: MenuName, reach: 'window', holdMs: HoldMs }])
    const menu: Hidden = { message, opened, done: false }
    hidden = menu
    if (!passTap(tap.list, true)) {
        end()
        return false
    }

    menu.timer = setTimeout(() => {
        if (hidden !== menu) return

        warn(
            'Phoenix opened no menu for a message that was double tapped, so nothing comes of the double tap',
        )
        end()
    }, OpenMs)
    return true
}

/** Closes a hidden menu that nobody needs anymore. If Phoenix keeps it, the app shows it after its time. */
function close(menu: Hidden) {
    menu.done = true

    const window = windowOf(pathOf(menu.view!))
    if (window && dismiss(window.id, window.name ?? null)) return
    warn("Duskcord couldn't close the menu of a message, so the menu shows")
    decide(menu.view!, true)
}

function pressRow(menu: Hidden, row: MenuRow) {
    const found = rowIn(menu.view!, row)
    if (!found?.name || !press(found.id, found.name)) {
        callApp('toast', Rows[row].missing(), false)
        close(menu)
        return
    }

    menu.done = true
    decide(menu.view!, false)
    menu.timer = setTimeout(() => {
        if (hidden !== menu) return

        warn(
            'Phoenix kept the menu of a message after Duskcord pressed a row of it, so the menu shows',
        )
        decide(menu.view!, true)
    }, PressedMs)
}

/**
 * Does what a row in the menu of the message does. Fails if Phoenix gives no way to it: without the menu on screen,
 * that is for every message but the one that the user just double tapped.
 */
export function choose(message: string, row: MenuRow) {
    if (hidden?.message === message && hidden.view !== undefined) {
        if (!hidden.done) pressRow(hidden, row)
        return
    }

    // The user has the menu open, as when a plugin has a row of its own in it
    for (const [view, of] of shown) {
        if (of !== message) continue

        const found = rowIn(view, row)
        if (found?.name && press(found.id, found.name)) return
        throw new Error(`Phoenix's menu of the message has no row to ${row}`)
    }

    if (!open(message, menu => pressRow(menu, row)))
        throw new Error(
            `Phoenix only lets Duskcord ${row} from the menu of a message or after a double tap on it`,
        )
}

/**
 * Opens the menu of the message that was double tapped without the user seeing it, and tells `then` whether the user
 * can edit the message. The menu closes after that, unless `then` chose a row of it. Returns whether the menu is on
 * its way.
 */
export function lookFirst(
    message: string,
    then: (canEdit: boolean) => void,
): boolean {
    return open(message, menu => then(rowIn(menu.view!, 'edit') !== undefined))
}

/** The user double tapped a message in this list. */
export function tapped(list: number, message: string) {
    tap = { list, message, at: hostNow() }
}

/** Whether what Duskcord does after a double tap is still under way. */
export const busy = () => hidden !== undefined

/** Hands the double tap on the message to Phoenix as it was. Phoenix reacts to it if the user turned that on. */
export function passOn(message: string): boolean {
    return tap?.message === message && passTap(tap.list, false)
}

/** Phoenix shows a menu of a message. Returns whether Duskcord opened it hidden, so it is none of the user's. */
export function takesMenu(view: number): boolean {
    const menu = hidden
    if (!menu || menu.view !== undefined) return false

    menu.view = view
    clearTimeout(menu.timer)
    try {
        menu.opened(menu)
    } catch (error) {
        hostLog(
            LogLevel.Error,
            `Duskcord failed in the menu of a message: ${describe(error)}`,
        )
    }
    if (!menu.done) close(menu)
    return true
}

/** The user opened the menu of this message. */
export function menuShown(view: number, message: string) {
    shown.set(view, message)
}

export function menuLeft(view: number) {
    shown.delete(view)
    if (hidden?.view === view) end()
}

/** The user holds a message, so the menu that comes next is theirs. */
export function userHeld() {
    if (hidden?.view === undefined) end()
}

/** Phoenix started its views anew, or scripts can't change its screens anymore. */
export function forgetMenus() {
    shown.clear()
    tap = undefined
    end()
}
