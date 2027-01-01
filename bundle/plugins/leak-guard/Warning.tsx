import { AlertActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { Finders } from './find'
import type { Leak } from './find'

let count = 0

/**
 * Asks before a message is sent.
 *
 * The promise never settles if the user doesn't send it. The chat would show an error for a rejected one.
 */
export function askToSend(
    leaks: Leak[],
    text: string,
    send: () => Promise<unknown>,
): Promise<unknown> {
    return new Promise((resolve, reject) => {
        AlertActionCreators.openAlert(
            `LEAK_GUARD_${count++}`,
            <Warning
                leaks={leaks}
                onSend={() => send().then(resolve, reject)}
                text={text}
            />,
        )
    })
}

function Warning({
    leaks,
    text,
    onSend,
}: {
    leaks: Leak[]
    text: string
    onSend(): void
}) {
    const list = leaks
        .map(({ kind, preview }) => `${Finders[kind].name}: ${preview}`)
        .join('\n')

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
            content={`Everyone in this chat could read it.\n\n${list}`}
            title="Send private data?"
        />
    )
}
