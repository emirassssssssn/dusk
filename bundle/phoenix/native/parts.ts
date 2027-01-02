import { createContext, useImperativeHandle, useRef } from 'react'
import { focusNode, sizeOf } from '../render/nodes'
import { touching } from './style'
import type { Ref, RefObject } from 'react'
import type { Size, ViewNode } from '../render/nodes'
import type { Direction, Props } from './style'

/**
 * What the parts of React Native have in common: how they answer a `ref`, and the props that every one of them takes.
 */

export type AnyProps = Record<string, any>

/** The direction of the view around a part. A part needs it to place itself across that direction. */
export const ParentDirection = createContext<Direction>('column')

const noop = () => {}

/** What an event of Phoenix hands to its listener in React Native. */
export function nativeEvent(details: Record<string, unknown> = {}) {
    return {
        nativeEvent: details,
        target: 0,
        currentTarget: 0,
        timeStamp: Date.now(),
        bubbles: false,
        cancelable: false,
        defaultPrevented: false,
        isDefaultPrevented: () => false,
        isPropagationStopped: () => false,
        preventDefault: noop,
        stopPropagation: noop,
        persist: noop,
    }
}

/**
 * A touch for the listeners of React Native. Phoenix tells where a finger is in the view that it touches, and never
 * where that view is on the screen. So both places that React Native tells are counted from the corner of the view.
 */
export function touchDetails(x: number, y: number) {
    return {
        identifier: 0,
        target: 0,
        timestamp: Date.now(),
        force: 1,
        locationX: x,
        locationY: y,
        pageX: x,
        pageY: y,
    }
}

/** What a press hands to its listener. Phoenix tells where the finger was, if it knows. */
export function pressEvent(payload?: unknown) {
    const details = (
        payload && typeof payload === 'object' ? payload : {}
    ) as Record<string, unknown>
    const { x, y } = details

    return nativeEvent(
        typeof x === 'number' && typeof y === 'number'
            ? { ...details, ...touchDetails(x, y) }
            : details,
    )
}

/**
 * What a part gives its `ref`. Phoenix tells how large a view is, and never where it is, so a view that is measured
 * is always at 0.
 */
export function handleOf(node: RefObject<ViewNode | null>) {
    const size = (tell: (width: number, height: number) => void) =>
        sizeOf(node.current, found =>
            tell(found?.width ?? 0, found?.height ?? 0),
        )

    return {
        measure(tell?: (...numbers: number[]) => void) {
            size((width, height) => tell?.(0, 0, width, height, 0, 0))
        },
        measureInWindow(tell?: (...numbers: number[]) => void) {
            size((width, height) => tell?.(0, 0, width, height))
        },
        measureLayout: noop,
        setNativeProps: noop as (props: AnyProps) => void,
        focus: () => void focusNode(node.current, true),
        blur: () => void focusNode(node.current, false),
    }
}

/**
 * Answers the `ref` of a part. Returns the one for the view that the part draws. [more] adds the calls that only
 * this kind of part has. It runs once.
 */
export function useHandle(
    ref: Ref<unknown> | undefined,
    more?: (node: RefObject<ViewNode | null>) => object,
): RefObject<ViewNode | null> {
    const node = useRef<ViewNode>(null)

    // biome-ignore lint/correctness/useExhaustiveDependencies: The calls of a part never change
    useImperativeHandle(
        ref,
        () => Object.assign(handleOf(node), more?.(node)),
        [],
    )
    return node
}

/** What a screen reader gets to know of a part. */
function accessibility(props: AnyProps): Props {
    const out: Props = {}
    const text = (name: string, value: unknown) => {
        if (typeof value === 'string' && value) out[name] = value
    }
    const flag = (name: string, value: unknown) => {
        if (typeof value === 'boolean') out[name] = value
    }

    const label = props.accessibilityLabel ?? props['aria-label']
    if (typeof label === 'string') out.accessibilityLabel = label
    const id = props.testID ?? props.nativeID ?? props.id
    if (typeof id === 'string') out.accessibilityId = id
    const role = props.accessibilityRole ?? props.role
    if (typeof role === 'string' && role !== 'none') out.role = role
    text('accessibilityHint', props.accessibilityHint)

    const state = (props.accessibilityState ?? {}) as AnyProps
    flag('accessibilityDisabled', state.disabled ?? props['aria-disabled'])
    flag('accessibilitySelected', state.selected ?? props['aria-selected'])
    flag('accessibilityChecked', state.checked ?? props['aria-checked'])
    flag('accessibilityExpanded', state.expanded ?? props['aria-expanded'])
    flag('accessibilityBusy', state.busy ?? props['aria-busy'])
    flag('accessible', props.accessible)

    if (
        props.accessibilityElementsHidden === true ||
        props['aria-hidden'] === true ||
        props.importantForAccessibility === 'no-hide-descendants'
    )
        out.accessibilityHidden = true
    return out
}

/** The props that every part takes: what a screen reader gets, and who wants to know how large the part is. */
export function shared(props: AnyProps): AnyProps {
    const out: AnyProps = accessibility(props)

    const { onLayout } = props
    if (typeof onLayout === 'function')
        out.onLayout = ({ width, height }: Size) =>
            onLayout(nativeEvent({ layout: { x: 0, y: 0, width, height } }))
    return out
}

/** React Native takes `pointerEvents` as a style and as a prop of a view. This is the prop. */
export function touches(props: AnyProps): Props {
    const value = touching(props.pointerEvents)
    return value ? { pointerEvents: value } : {}
}
