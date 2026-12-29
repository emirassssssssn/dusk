import { changeTheme, getLibrary } from '../library'

/**
 * The steps back and forward for each theme.
 *
 * Only for as long as Discord is open, as nobody wants to undo what they did last week.
 */

interface History {
    past: string[]
    future: string[]
}

const MaxSteps = 60

const histories = new Map<string, History>()
const listeners = new Set<() => void>()
/** Goes up with every change, for parts that draw the buttons. */
let version = 0

function tell() {
    version++
    for (const listener of [...listeners]) listener()
}

export function onHistoryChange(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export const getHistoryVersion = () => version

/** Call it before the code of a theme changes, with the code that it has. */
export function remember(id: string, code: string) {
    let history = histories.get(id)
    if (!history) histories.set(id, (history = { past: [], future: [] }))

    if (history.past.at(-1) !== code) history.past.push(code)
    if (history.past.length > MaxSteps) history.past.shift()
    history.future = []
    tell()
}

export const canUndo = (id: string) => !!histories.get(id)?.past.length
export const canRedo = (id: string) => !!histories.get(id)?.future.length

/**
 * Goes one step back or forward.
 *
 * @returns The change that is saved by then, or nothing if there is no step.
 */
export function stepHistory(
    id: string,
    direction: 'undo' | 'redo',
): Promise<void> | undefined {
    const history = histories.get(id)
    const saved = getLibrary().themes.find(theme => theme.id === id)
    if (!history || !saved) return

    const [from, to] =
        direction === 'undo'
            ? [history.past, history.future]
            : [history.future, history.past]
    const code = from.pop()
    if (code === undefined) return

    to.push(saved.code)
    tell()
    return changeTheme(id, { code })
}

/** A theme that is gone has nothing to go back to. */
export function forget(id: string) {
    if (histories.delete(id)) tell()
}
