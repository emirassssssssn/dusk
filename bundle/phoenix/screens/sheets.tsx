import {
    closeOverlaysOfUser,
    hangsOnPhoenix,
    leavePhoenix,
    OverlayOutlet,
    setPhoenixOutlet,
    watchOverlays,
} from '../discord/overlays'
import { callApp } from '../native/app'
import { ThemeRoot } from '../native/theme'
import { createRoot } from '../render/reconciler'
import { At, Spot } from './spot'
import { epoch, rootView, screensOn, watch } from './views'
import type { Root } from '../render/reconciler'
import type { Place } from './spot'

/**
 * Sheets of plugins over Phoenix's own screens.
 *
 * A sheet hangs on a view. Duskcord's section and its pages have one for it. While none of them shows, as in a chat,
 * the sheet hangs at the end of the view that holds all of Phoenix's screens, where Phoenix shows it above everything
 * else. Nothing of Duskcord is there while no sheet is open.
 */

let root: Root | undefined
let spot: Spot | undefined
let scheduled = false

/** The end of the view around all of Phoenix's screens. */
function place(): Place {
    const view = rootView()
    return view === undefined
        ? null
        : { epoch: epoch(), parent: view, side: 'end' }
}

function leave() {
    root?.render(null)
    spot?.end()
    spot = undefined
}

/** Phoenix takes no sheet. What the user may close doesn't come back later. */
function giveUp() {
    // First, so a sheet that leaves knows that it is closed and doesn't only move
    closeOverlaysOfUser()
    leave()
    leavePhoenix()
}

function settle() {
    scheduled = false
    if (!hangsOnPhoenix()) {
        if (spot) leave()
        return
    }
    // Phoenix's screens are off limits since the sheet opened
    if (!screensOn()) return giveUp()
    // Phoenix has no screens yet, as after a push message started the app. The sheet waits for the first one.
    const at = place()
    if (!at) return

    if (!spot) {
        const own = new Spot(() => {
            if (spot === own) settle()
        })
        spot = own
        // First, so the views are there when the sheet asks something of them, such as the focus
        if (!own.put([at])) return giveUp()
        root ??= createRoot('none')
        root.render(
            <ThemeRoot>
                <At direction="column" spot={own}>
                    <OverlayOutlet onPhoenix />
                </At>
            </ThemeRoot>,
        )
        return
    }
    // Phoenix can have no place for it
    if (!spot.put([at])) giveUp()
}

/** After the code that opened or closed the sheet, which can be a component that React is drawing. */
function settleSoon() {
    if (scheduled) return
    scheduled = true
    queueMicrotask(settle)
}

let started = false

/** Shows sheets over Phoenix's own screens. Does nothing if scripts can't change them. */
export function startSheets() {
    if (started || !screensOn()) return
    started = true
    setPhoenixOutlet(() => screensOn() && callApp<boolean>('showing') === false)
    watchOverlays(settleSoon)
    watch({ names: [], rooted: settleSoon, stopped: settleSoon })
}
