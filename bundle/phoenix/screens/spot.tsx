import { JsxRuntimeExports } from '../modules/react'
import { ParentDirection } from '../native/components'
import { createGraft, createPortal } from '../render/reconciler'
import type { ComponentType, ReactNode } from 'react'
import type { Direction } from '../native/style'
import type { GraftPlace } from '../render/nodes'

/**
 * What the parts of Phoenix's screens share: a spot among Phoenix's views for what plugins draw, elements that the
 * hooks of plugins see, and exports that tell of a patch.
 */

/** A place for a graft, or null where Phoenix has none. */
export type Place = GraftPlace | null

/**
 * A graft that looks for its place. Phoenix can refuse a place, and it can lose one when it changes its views.
 * `again` runs then, to look for a place anew. A place that was refused isn't asked for twice.
 */
export class Spot {
    readonly graft = createGraft()
    private readonly refused = new Set<string>()
    private asked: string | undefined

    constructor(again: () => void) {
        this.graft.onLost = () => {
            if (this.asked !== undefined) this.refused.add(this.asked)
            this.asked = undefined
            // After what the app tells next, which can be that the views around the place left
            setTimeout(again, 0)
        }
    }

    /** Phoenix's views changed, so a place that it refused before may be one now. */
    forgive() {
        this.refused.clear()
    }

    /**
     * Takes the first of the places that Phoenix didn't refuse. Without one, the views leave Phoenix's screen and
     * wait. Returns whether there was one.
     */
    put(places: readonly Place[]): boolean {
        for (const place of places) {
            if (!place) continue

            const key = JSON.stringify(place)
            if (this.refused.has(key)) continue
            this.asked = key
            this.graft.setPlace(place)
            return true
        }

        this.asked = undefined
        this.graft.setPlace(null)
        return false
    }

    /** The views leave for good. */
    end() {
        this.graft.onLost = undefined
        this.graft.setPlace(null)
    }
}

/** Draws what is inside it at a spot of one of Phoenix's screens. */
export function At(props: {
    spot: Spot
    /** How Phoenix lines up the views around the spot. */
    direction: Direction
    children?: ReactNode
}) {
    return createPortal(
        <ParentDirection.Provider value={props.direction}>
            {props.children}
        </ParentDirection.Provider>,
        props.spot.graft,
    )
}

/**
 * Makes an element the way Discord's own code does: through the JSX runtime that the bundle patches. So the hooks
 * of plugins for the component run.
 */
export function discord(
    type: ComponentType<any>,
    props: object,
    key?: string,
): ReactNode {
    return (
        JsxRuntimeExports.jsx as (
            type: unknown,
            props: object,
            key?: string,
        ) => ReactNode
    )(type, props, key)
}

/** The export of a function that a patch replaces, and that tells when one does. */
export const patchable = <T,>(get: () => T, set: (next: T) => void) => ({
    enumerable: true,
    configurable: true,
    get,
    set,
})
