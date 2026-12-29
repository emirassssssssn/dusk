import { lookupModule } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { registry } from '.'
import { t } from './messages'
import { placeOf, readArgs } from './registry'
import type { CommandContext } from './command'
import type { CommandEntry } from './registry'

// modules/application_commands/ApplicationCommandBuiltIns.tsx
interface BuiltInCommands {
    getBuiltInCommands(
        types: number[],
        includeOriginal: boolean,
        onlyText: boolean,
    ): { id?: string }[]
    BUILT_IN_COMMANDS?: { id?: string }[]
}

// actions/MessageActionCreators.tsx
interface MessageActionCreators {
    sendMessage(
        channelId: string,
        message: {
            content: string
            tts: boolean
            invalidEmojis: unknown[]
            validNonShortcutEmojis: unknown[]
        },
        waitForChannelReady: boolean | undefined,
        options: { nonce: string },
    ): Promise<unknown>
    editMessage(...args: unknown[]): unknown
    sendBotMessage(channelId: string, content: string): void
}

/** Start of Discord's time, which its IDs count from. */
const DiscordEpoch = 1420070400000

/** Errors of commands, by the ID of the plugin they belong to. */
type ErrorHandler = (error: unknown, entry: CommandEntry) => void
let onCommandError: ErrorHandler | undefined

export function setCommandErrorHandler(handler: ErrorHandler | undefined) {
    onCommandError = handler
}

function getMessageActions() {
    const [actions] = lookupModule(
        withProps<MessageActionCreators>('sendMessage', 'editMessage'),
    )
    if (!actions) throw new Error("Discord's message actions are not there")
    return actions
}

function run(
    entry: CommandEntry,
    values: Parameters<CommandEntry['discord']['execute']>[0],
    discordContext: Parameters<CommandEntry['discord']['execute']>[1],
) {
    const { command } = entry
    const place = placeOf(discordContext)

    const reply = (content: string) =>
        getMessageActions().sendBotMessage(place.channelId, content)

    const context: CommandContext = {
        ...place,
        args: readArgs(command.options, values),
        reply,
        async send(content) {
            await getMessageActions().sendMessage(
                place.channelId,
                {
                    content,
                    tts: false,
                    invalidEmojis: [],
                    validNonShortcutEmojis: [],
                },
                undefined,
                // Looks like the IDs Discord makes for its own messages
                { nonce: String((Date.now() - DiscordEpoch) * 4194304) },
            )
        },
    }

    const fail = (error: unknown) => {
        try {
            onCommandError?.(error, entry)
        } catch {}

        try {
            reply(
                t.commandFailed(
                    command.name,
                    error instanceof Error ? error.message : String(error),
                ),
            )
        } catch {}
    }

    try {
        Promise.resolve(command.execute(context)).catch(fail)
    } catch (error) {
        fail(error)
    }
}

let unpatch: (() => void) | undefined

/**
 * Adds the registered commands to the built-in ones that Discord lists.
 * The patch waits for Discord to load its commands, which happens when the user first types a slash.
 */
export function installCommands() {
    if (unpatch) return

    registry.setRunner(run)

    unpatch = lazyModule(
        withProps<BuiltInCommands>('getBuiltInCommands', 'BUILT_IN_COMMANDS'),
    ).instead('getBuiltInCommands', function (args, original) {
        const builtIn = Reflect.apply(original, this, args)

        try {
            const all = (this as BuiltInCommands | undefined)?.BUILT_IN_COMMANDS
            return registry.addTo(
                builtIn,
                args[0],
                args[2],
                Array.isArray(all) ? all : undefined,
            ) as typeof builtIn
        } catch {
            return builtIn
        }
    })
}
