/** What a double tap on a message can do. */
export type Action = 'react' | 'reply' | 'edit' | 'copy' | 'nothing'

export interface Storage {
    /** For the messages of the user. */
    own: Action
    /** For the messages of everyone else. */
    others: Action
}

export const Defaults: Storage = { own: 'edit', others: 'reply' }

/** Only the user can edit their own messages. */
export const OwnActions: readonly Action[] = [
    'edit',
    'reply',
    'react',
    'copy',
    'nothing',
]
export const OtherActions: readonly Action[] = [
    'reply',
    'react',
    'copy',
    'nothing',
]

export const ActionNames: Record<Action, { label: string; subLabel: string }> =
    {
        edit: {
            label: 'Edit',
            subLabel: 'Opens the message in the text box to change it',
        },
        reply: {
            label: 'Reply',
            subLabel: 'Starts a reply and opens the keyboard',
        },
        react: {
            label: 'React',
            subLabel: "Discord's own action, with the emoji from its settings",
        },
        copy: {
            label: 'Copy text',
            subLabel: 'Puts the text in the clipboard',
        },
        nothing: { label: 'Nothing', subLabel: 'A double tap does nothing' },
    }

/** The action for a message, from settings that could be old or broken. */
export function chooseAction(
    settings: Partial<Storage> | undefined,
    isOwn: boolean,
): Action {
    const allowed = isOwn ? OwnActions : OtherActions
    const chosen = isOwn ? settings?.own : settings?.others
    if (chosen && allowed.includes(chosen)) return chosen
    return isOwn ? Defaults.own : Defaults.others
}
