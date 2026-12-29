/** A text, or a function that gives it, for a text that follows the language. */
export type CommandText = string | (() => string)

/**
 * What an option takes:
 * - `string`, `integer`, `number` and `boolean` give a value of that kind.
 * - `user`, `channel` and `role` let the user pick one, and give its ID.
 */
export type CommandOptionType =
    | 'string'
    | 'integer'
    | 'number'
    | 'boolean'
    | 'user'
    | 'channel'
    | 'role'

export interface CommandChoice {
    /** What the user reads. */
    name: CommandText
    /** What the command gets. */
    value: string | number
}

export interface CommandOption {
    /** Lower case, without spaces, up to 32 letters. */
    name: string
    description: CommandText
    /** @default 'string' */
    type?: CommandOptionType
    /** Required options show before the others. */
    isRequired?: boolean
    /** Values to pick from, for a `string`, `integer` or `number` option. */
    choices?: readonly CommandChoice[]
    minValue?: number
    maxValue?: number
    minLength?: number
    maxLength?: number
}

export type CommandArgs = Record<string, string | number | boolean | undefined>

/** Where a command runs. */
export interface CommandPlace {
    channelId: string
    /** Nothing in a direct message. */
    guildId?: string
    /** Discord's own record of the channel. */
    channel: unknown
    /** Discord's own record of the server. */
    guild?: unknown
}

export interface CommandContext extends CommandPlace {
    /** Values of the options by name. An option that the user left out is not there. */
    args: CommandArgs
    /**
     * Shows a message in the channel that only the user sees, from Discord's built-in bot.
     * Nothing goes to Discord's servers.
     */
    reply(content: string): void
    /** Sends a message to the channel as the user, as if they typed it. */
    send(content: string): Promise<void>
}

export interface Command {
    /** Lower case, without spaces, up to 32 letters. The user types it after a slash. */
    name: string
    description: CommandText
    options?: readonly CommandOption[]
    /** Hides the command where it gives `false`, such as outside of servers. */
    isAvailable?(place: CommandPlace): boolean
    /**
     * Runs the command. An error, or a promise that rejects, shows the user a message that only they see.
     */
    execute(context: CommandContext): unknown
}
