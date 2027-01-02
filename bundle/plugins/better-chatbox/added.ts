import { createElement } from 'react'
import { getTextAction, QuickActions } from './actions'
import { parts } from './discord'
import { getIconComponent } from './icons'
import { findSide } from './layout'
import type { ReactElement } from 'react'
import type { ActionContext } from './actions'
import type { Settings } from './settings'

/** A button that the user added to the bar. */
export interface AddedButton {
    id: string
    element: ReactElement
}

/** The buttons of this plugin that are in the user's bar and that do something in this chat. */
export function getAddedButtons(
    { layout, textButtons }: Settings,
    context: ActionContext,
): AddedButton[] {
    if (!layout) return []

    return [...QuickActions, ...textButtons.map(getTextAction)]
        .filter(
            action =>
                findSide(layout, action.id) && action.isAvailable(context),
        )
        .map(action => ({
            id: action.id,
            element: createElement(parts.ButtonPiece, {
                accessibilityLabel: action.label,
                IconComponent: getIconComponent(action.icon),
                onPress: () => action.press(context),
            }),
        }))
}
