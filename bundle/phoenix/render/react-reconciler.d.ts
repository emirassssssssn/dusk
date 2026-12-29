// The package brings no types. The renderer uses it through its documented host config.
declare module 'react-reconciler' {
    const Reconciler: (config: never) => any
    export default Reconciler
}

declare module 'react-reconciler/constants' {
    export const ConcurrentRoot: number
    export const DefaultEventPriority: number
    export const DiscreteEventPriority: number
    export const NoEventPriority: number
}
