import { forwardRef, useContext } from 'react'
import { ParentDirection, shared, touches, useHandle } from './parts'
import { useResponder } from './responder'
import { flattenStyle, viewProps, wraps } from './style'
import { useLightTheme } from './theme'
import type { AnyProps } from './parts'
import type { Direction } from './style'

export const View = forwardRef(function View(props: AnyProps, ref) {
    useLightTheme()
    const parent = useContext(ParentDirection)
    const style = flattenStyle(props.style)
    const view = viewProps(style, parent)
    const node = useHandle(ref)

    // A row whose children go on to a next row is another kind of view in Phoenix
    const Kind = wraps(style) ? 'flow' : 'view'

    return (
        <ParentDirection.Provider value={view.direction as Direction}>
            <Kind
                ref={node}
                {...view}
                {...touches(props)}
                {...shared(props)}
                {...useResponder(props)}
            >
                {props.children}
            </Kind>
        </ParentDirection.Provider>
    )
})
