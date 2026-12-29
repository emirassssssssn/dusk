// Changes to the element trees that Discord's menus draw. Nothing here imports React, so tests use plain objects.
//
// Discord keeps the trees of some menus between two draws. So a change never touches the tree it got: it copies
// the elements on the way to the changed one, and leaves the rest as it is.

export interface ElementLike {
    type: unknown
    props: { children?: unknown; [key: string]: unknown }
    key?: unknown
}

export interface TreeTools {
    isElement(value: unknown): value is ElementLike
    /** Returns a copy of an element with some props changed. */
    clone(element: ElementLike, props: Record<string, unknown>): ElementLike
}

/** Levels of elements that a search goes down. Lists of children don't count. */
export const DefaultDepth = 8

/**
 * Replaces the first element of a tree that {@link replace} gives a new element for.
 * Looks at an element before its children, and at children in their order.
 *
 * @returns The new tree, or `undefined` if no element was replaced.
 */
export function replaceFirst(
    root: unknown,
    tools: TreeTools,
    maxDepth: number,
    replace: (element: ElementLike) => ElementLike | undefined,
): unknown {
    function visit(node: unknown, depth: number): unknown {
        if (Array.isArray(node)) {
            for (let index = 0; index < node.length; index++) {
                const next = visit(node[index], depth)
                if (next === undefined) continue

                const copy = [...node]
                copy[index] = next
                return copy
            }

            return
        }

        if (!tools.isElement(node)) return

        const replaced = replace(node)
        if (replaced) return replaced
        if (depth <= 0) return

        const children = visit(node.props.children, depth - 1)
        if (children !== undefined) return tools.clone(node, { children })
    }

    return visit(root, maxDepth)
}

/**
 * Adds an element at the end of the first list of children, below wrappers with one child.
 * That list holds the groups of rows in Discord's sheets.
 *
 * @returns The new tree, or `undefined` if the tree has no such list.
 */
export function appendToFirstList(
    root: unknown,
    tools: TreeTools,
    added: unknown,
    maxDepth = DefaultDepth,
): unknown {
    return replaceFirst(root, tools, maxDepth, element => {
        const { children } = element.props
        if (!Array.isArray(children)) return

        return tools.clone(element, { children: [...children, added] })
    })
}

/**
 * Adds an element to a list of children, right after the last child that {@link isAnchor} knows.
 *
 * @returns The new tree, or `undefined` if no list has such a child.
 */
export function insertAfter(
    root: unknown,
    tools: TreeTools,
    isAnchor: (child: ElementLike) => boolean,
    added: unknown,
    maxDepth = DefaultDepth,
): unknown {
    return replaceFirst(root, tools, maxDepth, element => {
        const { children } = element.props
        if (!Array.isArray(children)) return

        let index = children.length - 1
        while (index >= 0) {
            const child: unknown = children[index]
            if (tools.isElement(child) && isAnchor(child)) break
            index--
        }
        if (index < 0) return

        return tools.clone(element, {
            children: [
                ...children.slice(0, index + 1),
                added,
                ...children.slice(index + 1),
            ],
        })
    })
}

/**
 * Adds items to the first pop-up menu of a tree. Such a menu takes its items as a list, or as a list of groups,
 * and draws the button that opens it with a function.
 *
 * @returns The new tree, or `undefined` if the tree has no pop-up menu.
 */
export function addPopupItems(
    root: unknown,
    tools: TreeTools,
    items: readonly unknown[],
    maxDepth = DefaultDepth,
): unknown {
    return replaceFirst(root, tools, maxDepth, element => {
        const { items: own, children } = element.props
        if (!Array.isArray(own) || typeof children !== 'function') return

        return tools.clone(element, {
            items: own.some(Array.isArray)
                ? [...own, [...items]]
                : [...own, ...items],
        })
    })
}

/** Returns the name of the component that an element draws, also below `memo` and `forwardRef`. */
export function componentNameOf(type: unknown): string | undefined {
    for (let depth = 0; depth < 4 && type; depth++) {
        if (typeof type === 'function') return type.name || undefined
        if (typeof type !== 'object') return

        const {
            displayName,
            type: inner,
            render,
        } = type as {
            displayName?: unknown
            type?: unknown
            render?: unknown
        }
        if (typeof displayName === 'string' && displayName) return displayName
        type = inner ?? render
    }
}
