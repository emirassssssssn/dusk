import { Dispatcher } from '../common/flux'
import type { FluxEventDispatchPatch } from '../flux/dispatcher'

export const fPatchesAll: Set<FluxEventDispatchPatch<any>> = new Set()
export const fPatches: Map<string, Set<FluxEventDispatchPatch<any>>> = new Map()

/**
 * In Discord's Phoenix client the dispatcher is Duskcord's own. It has to know which events a patch can block or
 * change, as Phoenix gets them another way, see `phoenix/discord/incoming.ts`. Discord's dispatcher has no such
 * function.
 */
export function tellPatches() {
    const { onPatches } = Dispatcher as {
        onPatches?: (types: string[] | undefined) => void
    }
    if (typeof onPatches !== 'function') return

    onPatches(
        fPatchesAll.size
            ? undefined
            : [...fPatches].filter(([, set]) => set.size).map(([type]) => type),
    )
}

const originalDispatch = Dispatcher.dispatch.bind(Dispatcher)
Dispatcher.dispatch = payload => {
    let res: typeof payload | undefined | void = payload

    for (const patch of fPatchesAll)
        try {
            res = patch(res!)
            if (!res) break
        } catch {}

    if (res) {
        const specifics = fPatches.get(payload.type)
        if (specifics?.size)
            for (const patch of specifics)
                try {
                    res = patch(res!)
                    if (!res) break
                } catch {}
    }

    if (res) return originalDispatch(res)
    // If res is undefined, the event is blocked
    return Promise.resolve()
}
