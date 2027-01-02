import { above, epoch } from './views'
import type { GraftPlace } from '../render/nodes'
import type { ViewInfo } from './views'

/**
 * Where things are in Phoenix's tree of views, worked out from the few views that Discord named.
 *
 * Most views of Phoenix have no name. A part of a screen is found by a named view in it, and by how the views
 * around that one hang together.
 */

/** How far up a screen is looked at. Phoenix's bars and lists of messages are less deep. */
export const MaxSteps = 24

/** As the app does when it hides a view: at most this many nameless views around it count as its wrappers. */
const MaxWrappers = 4

/**
 * The place of the view in its row: the view itself, or the outermost nameless view around it that holds nothing
 * else. `path` is the view and the views around it, from the view outward. Returns its index in `path`.
 */
export function wrapperIndex(path: readonly ViewInfo[]): number {
    let at = 0
    while (at < MaxWrappers) {
        const parent = path[at + 1]
        if (
            !parent ||
            parent.name !== undefined ||
            parent.children.length !== 1
        )
            break
        at++
    }
    return at
}

/**
 * The first view that is around both views. `a` and `b` are the paths of the two, from each view outward. Returns
 * its index in both paths.
 */
export function meetingPoint(
    a: readonly ViewInfo[],
    b: readonly ViewInfo[],
): { a: number; b: number } | undefined {
    const inB = new Map<number, number>()
    for (let i = 0; i < b.length; i++) inB.set(b[i]!.id, i)

    for (let i = 0; i < a.length; i++) {
        const at = inB.get(a[i]!.id)
        if (at !== undefined) return { a: i, b: at }
    }
    return undefined
}

/**
 * Which one of several views another one belongs to: the one that it meets first on the way outward, and of two that
 * are as near the later one. Two chats on the screen have the same parts each. `path` leads from the view outward, and
 * so does the path of each of `others`.
 */
export function ownerOf<Owner>(
    path: readonly ViewInfo[],
    others: Iterable<readonly [owner: Owner, path: readonly ViewInfo[]]>,
) {
    let best:
        | {
              owner: Owner
              path: readonly ViewInfo[]
              meet: { a: number; b: number }
          }
        | undefined
    for (const [owner, other] of others) {
        const meet = meetingPoint(path, other)
        if (
            meet &&
            (!best ||
                meet.a < best.meet.a ||
                (meet.a === best.meet.a && meet.b <= best.meet.b))
        )
            best = { owner, path: other, meet }
    }
    return best
}

/** The kinds of views that show a text, which hold no other views. */
const Texts: readonly string[] = ['text', 'markup']

/** The end of a part of a screen: inside the view, or right after it if it is a text. `path` leads outward. */
export function placeAtEnd(path: readonly ViewInfo[]): GraftPlace | null {
    const own = path[0]
    if (!own) return null
    return Texts.includes(own.kind)
        ? placeBeside(path, 0, 'after')
        : placeInside(own, 'end')
}

/** The kinds of views that Phoenix shows above the rest of the screen. */
const Windows: readonly string[] = ['sheet', 'modal', 'popover']

/** The window of Phoenix that the view is in, such as a sheet, if it is in one. */
export const windowOf = (path: readonly ViewInfo[]): ViewInfo | undefined =>
    path.find(view => Windows.includes(view.kind))

/**
 * Whether two views are parts of one screen: not of two pages of a navigator, and none of them in a window where the
 * other isn't. `meet` is where their paths meet, see {@link meetingPoint}.
 */
export const isOneScreen = (
    a: readonly ViewInfo[],
    b: readonly ViewInfo[],
    meet: { a: number; b: number },
): boolean =>
    a[meet.a]?.kind !== 'navigator' &&
    !windowOf(a.slice(0, meet.a)) &&
    !windowOf(b.slice(0, meet.b))

/**
 * Where another group goes in a menu: after the groups of rows that it has.
 *
 * `menu` is the menu and what is inside it, each view before the ones inside it. `isRow` tells the rows that have a
 * name. They hang in groups, and the groups in a column. The column is the deepest view that has every row in it,
 * unless each row hangs there alone: then that view is the only group, and the new one goes beside it.
 */
export function placeOfGroup(
    menu: readonly ViewInfo[],
    isRow: (view: ViewInfo) => boolean,
): GraftPlace | null {
    const top = menu[0]
    if (!top) return null

    const byId = new Map(menu.map(view => [view.id, view]))
    /** How many rows are in each view. */
    const counts = new Map<number, number>()
    const rows = menu.filter(view => view !== top && isRow(view))
    for (const row of rows)
        for (
            let view: ViewInfo | undefined = row;
            view;
            view =
                view === top || view.parent === undefined
                    ? undefined
                    : byId.get(view.parent)
        )
            counts.set(view.id, (counts.get(view.id) ?? 0) + 1)

    // The views come from the outside in, so the last one with every row is the deepest
    const column = menu.findLast(
        view => !rows.includes(view) && counts.get(view.id) === rows.length,
    )
    if (!rows.length || !column || column === top)
        return placeInside(top, 'end')
    if (column.children.some(child => (counts.get(child) ?? 0) > 1))
        return placeInside(column, 'end')

    const around = column.parent === undefined ? top : byId.get(column.parent)
    return around ? placeBeside([column, around], 0, 'after') : null
}

/** The views around one, from the view outward. */
export const pathOf = (id: number): ViewInfo[] => above(id, MaxSteps)

/** A place beside the view `path[index]`, among the children of the view around it. */
export function placeBeside(
    path: readonly ViewInfo[],
    index: number,
    side: 'before' | 'after',
): GraftPlace | null {
    const anchor = path[index]
    const parent = path[index + 1]
    if (!anchor || !parent) return null

    return {
        epoch: epoch(),
        parent: parent.id,
        ...(parent.name !== undefined && { parentName: parent.name }),
        anchor: anchor.id,
        ...(anchor.name !== undefined && { anchorName: anchor.name }),
        side,
    }
}

/** A place at the start or the end of a view's children. */
export function placeInside(view: ViewInfo, side: 'start' | 'end'): GraftPlace {
    return {
        epoch: epoch(),
        parent: view.id,
        ...(view.name !== undefined && { parentName: view.name }),
        side,
    }
}
