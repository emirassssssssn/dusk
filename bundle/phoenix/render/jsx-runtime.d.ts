// biome-ignore-all lint/correctness/noUnusedVariables: TypeScript reads the names of this namespace
import type * as React from 'react'

/**
 * The types of JSX in this folder. An element with a lowercase name is a kind of Phoenix view, which takes Phoenix's
 * props by name, and a function under `onPress` and the like for an event. Everything else is React's.
 */

/** Phoenix has many props, and new builds add more, so they are not listed here. */
type ViewProps = { children?: React.ReactNode; key?: React.Key | null } & {
    [prop: string]: any
}

export namespace JSX {
    type ElementType = React.JSX.ElementType
    interface Element extends React.JSX.Element {}
    interface ElementClass extends React.JSX.ElementClass {}
    interface ElementAttributesProperty
        extends React.JSX.ElementAttributesProperty {}
    interface ElementChildrenAttribute
        extends React.JSX.ElementChildrenAttribute {}
    type LibraryManagedAttributes<C, P> = React.JSX.LibraryManagedAttributes<
        C,
        P
    >
    interface IntrinsicAttributes extends React.JSX.IntrinsicAttributes {}
    interface IntrinsicClassAttributes<T>
        extends React.JSX.IntrinsicClassAttributes<T> {}

    interface IntrinsicElements {
        view: ViewProps
        text: ViewProps
        image: ViewProps
        stack: ViewProps
        scroll: ViewProps
        hscroll: ViewProps
        list: ViewProps
        flow: ViewProps
        input: ViewProps
        spinner: ViewProps
        slider: ViewProps
        sheet: ViewProps
        modal: ViewProps
        canvas: ViewProps
        lottie: ViewProps
        webframe: ViewProps
    }
}

export { Fragment, jsx, jsxs } from 'react/jsx-runtime'
