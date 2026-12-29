import { FiberTag } from '../fiber'
import type { Fiber } from '../fiber'

/** A fiber with nothing in it, for tests. */
export function fiber(
    tag: number,
    type: unknown = null,
    extra: Partial<Fiber> = {},
): Fiber {
    return {
        tag,
        type,
        elementType: type,
        memoizedProps: {},
        memoizedState: null,
        stateNode: null,
        return: null,
        child: null,
        sibling: null,
        alternate: null,
        ...extra,
    }
}

/** Makes `children` the children of `parent`, in order. */
export function link(parent: Fiber, ...children: Fiber[]) {
    parent.child = children[0] ?? null
    children.forEach((child, index) => {
        child.return = parent
        child.sibling = children[index + 1] ?? null
    })
    return parent
}

export const host = (name: string, extra: Partial<Fiber> = {}) =>
    fiber(FiberTag.Host, name, extra)
