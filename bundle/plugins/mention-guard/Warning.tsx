import { AlertActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'

interface WarningProps {
    /** Who the message notifies, such as `@everyone`. */
    mentions: string
    /** Number of people in the server, if known. */
    members?: number
    text: string
}

let count = 0

/**
 * Asks before a message is sent.
 *
 * The promise never settles if the user doesn't send it. The chat would show an error for a rejected one.
 */
export function askToSend(
    props: WarningProps,
    send: () => Promise<unknown>,
): Promise<unknown> {
    return new Promise((resolve, reject) => {
        AlertActionCreators.openAlert(
            `MENTION_GUARD_${count++}`,
            <Warning {...props} onSend={() => send().then(resolve, reject)} />,
        )
    })
}

function Warning({
    mentions,
    members,
    text,
    onSend,
}: WarningProps & { onSend(): void }) {
    const size = members
        ? ` This server has ${members.toLocaleString()} members.`
        : ''

    return (
        <Design.AlertModal
            actions={
                <>
                    <Design.AlertActionButton
                        text="Don't send"
                        variant="primary"
                    />
                    <Design.AlertActionButton
                        onPress={() => Clipboard.setString(text)}
                        text="Copy message and don't send"
                        variant="secondary"
                    />
                    <Design.AlertActionButton
                        onPress={onSend}
                        text="Send anyway"
                        variant="destructive"
                    />
                </>
            }
            content={`Your message mentions ${mentions}.${size}`}
            title="Notify many people?"
        />
    )
}
