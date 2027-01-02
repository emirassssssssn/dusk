import { Fragment, createElement as h } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host', () => import('../../native/tests/host'))

import { phoenix } from '../../native/tests/host'
import { clear, draw, settle, shown, tell } from '../../native/tests/screen'
import { dispatchViewEvent } from '../../render/reconciler'
import { AlertActionButton } from '../design/buttons'
import {
    ActionSheet,
    ActionSheetActionCreators,
    AlertActionCreators,
    AlertModal,
    closeOverlaysOfUser,
    hangsOnPhoenix,
    OverlayOutlet,
    setPhoenixOutlet,
} from '../overlays'

/** Whether a view of Duskcord is on the screen. While none is, a sheet hangs on Phoenix's own screens. */
let isShowing = true

beforeEach(() => {
    vi.useFakeTimers()
    clear()
    isShowing = true
    setPhoenixOutlet(() => !isShowing)
})
afterEach(async () => {
    ActionSheetActionCreators.hideAllActionSheets()
    AlertActionCreators.dismissAlerts()
    await settle()
    vi.useRealTimers()
})

const sheets = () =>
    [...phoenix.views.values()].filter(view => view.kind === 'sheet')
const textsOf = (sheet: { children: number[] }) =>
    shown(sheet.children)
        .filter(view => view.kind === 'text')
        .map(view => view.props.text)
const names = () => sheets().flatMap(textsOf)

/** Opens a sheet and counts how often it tells that it closed. */
async function openSheet(name: string, stacking?: string) {
    const sheet = { closed: 0 }
    ActionSheetActionCreators.openLazy(
        Promise.resolve({
            default: () =>
                h(
                    ActionSheet,
                    { onDismiss: () => sheet.closed++ },
                    h('text', { text: name }),
                ),
        }),
        name,
        {},
        stacking,
    )
    await settle()
    return sheet
}

describe('a sheet tells its component once that it closed', () => {
    it('when code closes it', async () => {
        draw(h(OverlayOutlet))
        const one = await openSheet('one')
        expect(names()).toEqual(['one'])

        ActionSheetActionCreators.hideActionSheet('one')
        await settle()
        expect([names(), one.closed]).toEqual([[], 1])
    })

    it('when the user swipes it away', async () => {
        draw(h(OverlayOutlet))
        const one = await openSheet('one')

        dispatchViewEvent(sheets()[0]!.id, 'dismiss', undefined)
        await settle()
        expect([names(), one.closed]).toEqual([[], 1])
    })

    it('when another one takes its place', async () => {
        draw(h(OverlayOutlet))
        const one = await openSheet('one')
        const two = await openSheet('two')

        expect(names()).toEqual(['two'])
        expect([one.closed, two.closed]).toEqual([1, 0])
    })

    it('when it moved to another view before', async () => {
        draw(h(OverlayOutlet))
        const one = await openSheet('one')

        // The settings closed, and another change has the sheet look for a new place
        isShowing = false
        AlertActionCreators.openAlert('two', h('text', { text: 'two' }))
        await settle()
        expect([sheets().length, hangsOnPhoenix()]).toEqual([0, true])
        draw(h(OverlayOutlet, { onPhoenix: true }))
        await settle()
        expect([names(), one.closed]).toEqual([['one', 'two'], 0])

        ActionSheetActionCreators.hideActionSheet('one')
        await settle()
        expect([names(), one.closed]).toEqual([['two'], 1])
    })

    it('when it closes on its way to another view', async () => {
        draw(h(OverlayOutlet))
        const one = await openSheet('one', 'stack')
        AlertActionCreators.openAlert('two', h('text', { text: 'two' }))
        await settle()

        isShowing = false
        AlertActionCreators.dismissAlert('two')
        await settle()
        expect([sheets().length, one.closed]).toEqual([0, 0])

        closeOverlaysOfUser()
        await settle()
        expect(one.closed).toBe(1)
        draw(h(OverlayOutlet, { onPhoenix: true }))
        await settle()
        expect([sheets().length, one.closed]).toEqual([0, 1])
    })
})

describe('a button of an alert', () => {
    /** Ends what the button of each alert does, in the order of the presses. */
    let ends: Array<() => void>
    beforeEach(() => void (ends = []))

    function ask(key = 'ask') {
        const onPress = () => new Promise<void>(end => void ends.push(end))
        AlertActionCreators.openAlert(
            key,
            h(AlertModal, {
                title: 'Delete it?',
                actions: h(
                    Fragment,
                    {},
                    h(AlertActionButton, { text: 'Delete', onPress }),
                    h(AlertActionButton, { text: 'Cancel' }),
                ),
            }),
        )
        return settle()
    }

    /** Presses a button by its text. Returns whether it took the press. */
    function press(text: string) {
        const isIn = (view: { children: number[] }) =>
            textsOf(view).includes(text)
        const [button] = [...phoenix.views.values()]
            .filter(view => (view.props.on as string[])?.includes('press'))
            .filter(isIn)
        return button !== undefined && tell(button, 'press')
    }

    it('works once, also if the alert shows again meanwhile', async () => {
        draw(h(OverlayOutlet))
        await ask()
        expect(names()).toEqual(['Delete it?', 'Delete', 'Cancel'])
        expect(press('Delete')).toBe(true)
        await settle()
        expect(names()).toEqual(['Delete it?', 'Cancel'])

        // Another page opens above this one, and closes again
        const redraw = draw(h(OverlayOutlet))
        await settle()
        expect(names()).toEqual([])
        redraw(null)
        await settle()
        expect(names()).toEqual(['Delete it?', 'Cancel'])
        expect(press('Delete')).toBe(false)

        ends[0]!()
        await settle()
        expect([names(), ends.length]).toEqual([[], 1])
    })

    it('lets the user leave while it works', async () => {
        draw(h(OverlayOutlet))
        await ask()
        press('Delete')
        await settle()
        expect(press('Cancel')).toBe(true)
        await settle()
        expect(names()).toEqual([])
    })

    it('keeps its alert over a chat while other sheets come and go', async () => {
        isShowing = false
        draw(h(OverlayOutlet, { onPhoenix: true }))
        await ask()
        press('Delete')
        await openSheet('one', 'stack')
        expect(names()).toEqual(['Delete it?', 'Cancel', 'one'])
        ActionSheetActionCreators.hideActionSheet('one')
        await settle()
        expect(names()).toEqual(['Delete it?', 'Cancel'])

        ends[0]!()
        await settle()
        expect([names(), hangsOnPhoenix()]).toEqual([[], false])
    })

    it('closes only its own alert', async () => {
        draw(h(OverlayOutlet))
        await ask()
        press('Delete')
        await settle()
        // The user swipes it away while it works, and something asks the same about another thing
        dispatchViewEvent(sheets()[0]!.id, 'dismiss', undefined)
        await settle()
        await ask()

        ends[0]!()
        await settle()
        expect(names()).toEqual(['Delete it?', 'Delete', 'Cancel'])
    })
})

describe('a sheet of Phoenix', () => {
    it('tells when what plugins added to it leaves', async () => {
        const closed = vi.fn()
        const redraw = draw(h(ActionSheet, { onDismiss: closed }))
        expect(closed).not.toHaveBeenCalled()

        redraw(null)
        await settle()
        expect(closed).toHaveBeenCalledOnce()
    })
})
