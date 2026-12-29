// The list of commands and the objects Discord gets for them. Nothing here touches Discord.
import type {
    Command,
    CommandArgs,
    CommandOption,
    CommandOptionType,
    CommandPlace,
    CommandText,
} from './command'

// Numbers of Discord's API, the same on every platform
const ChatCommandType = 1
const BuiltInInputType = 0
/** ID of the "Built-In" section, which Discord's own commands are in. */
const BuiltInSectionId = '-1'

const OptionTypes: Record<CommandOptionType, number> = {
    string: 3,
    integer: 4,
    boolean: 5,
    user: 6,
    channel: 7,
    role: 8,
    number: 10,
}

const MaxNameLength = 32
const MaxChoices = 25

/** A value of an option as Discord hands it to a command. */
export interface DiscordOptionValue {
    name: string
    value?: unknown
}

/** What Discord hands to a command next to the values. */
export interface DiscordCommandContext {
    channel?: { id?: string; guild_id?: string | null } | null
    guild?: { id?: string } | null
}

/** A command in the form of Discord's own built-in commands. */
export interface DiscordCommand {
    /** Negative number as a text, like the IDs of Discord's own commands. Given on first use. */
    id?: string
    name: string
    untranslatedName: string
    displayName: string
    type: number
    inputType: number
    applicationId: string
    readonly description: string
    readonly untranslatedDescription: string
    readonly displayDescription: string
    options: DiscordCommandOption[]
    predicate(context: DiscordCommandContext): boolean
    execute(values: DiscordOptionValue[], context: DiscordCommandContext): void
}

export interface DiscordCommandOption {
    name: string
    displayName: string
    type: number
    readonly description: string
    readonly displayDescription: string
    required: boolean
    choices?: {
        readonly name: string
        readonly displayName: string
        value: string | number
    }[]
    minValue?: number
    maxValue?: number
    minLength?: number
    maxLength?: number
}

export interface CommandEntry {
    command: Command
    /** ID of the plugin that the command belongs to. Nothing for Duskcord's own commands. */
    owner?: string
    discord: DiscordCommand
}

/** Runs a command with what Discord handed over. Set by the part that knows how to send messages. */
export type CommandRunner = (
    entry: CommandEntry,
    values: DiscordOptionValue[],
    context: DiscordCommandContext,
) => void

const textOf = (text: CommandText) =>
    typeof text === 'function' ? text() : text

function checkName(name: unknown, what: string): asserts name is string {
    if (
        typeof name !== 'string' ||
        !name ||
        name.length > MaxNameLength ||
        name !== name.toLowerCase() ||
        /[\s/]/.test(name)
    )
        throw new Error(
            `The name of ${what} has to be lower case without spaces, up to ${MaxNameLength} letters: ${JSON.stringify(name)}`,
        )
}

function checkCommand(command: Command) {
    checkName(command.name, 'a command')

    if (typeof command.execute !== 'function')
        throw new Error(`The command "${command.name}" has no execute function`)
    if (!command.description)
        throw new Error(`The command "${command.name}" has no description`)

    const names = new Set<string>()
    for (const option of command.options ?? []) {
        checkName(option.name, `an option of the command "${command.name}"`)

        if (names.has(option.name))
            throw new Error(
                `The command "${command.name}" has two options with the name "${option.name}"`,
            )
        names.add(option.name)

        if (!option.description)
            throw new Error(
                `The option "${option.name}" of the command "${command.name}" has no description`,
            )
        if (
            option.type !== undefined &&
            !Object.hasOwn(OptionTypes, option.type)
        )
            throw new Error(
                `The option "${option.name}" of the command "${command.name}" has the unknown type "${option.type}"`,
            )
        if (option.choices && option.choices.length > MaxChoices)
            throw new Error(
                `The option "${option.name}" of the command "${command.name}" has more than ${MaxChoices} choices`,
            )
    }
}

/** Reads the place a command runs in from what Discord hands over. */
export function placeOf(context: DiscordCommandContext): CommandPlace {
    const channel = context?.channel
    const guild = context?.guild

    return {
        channelId: String(channel?.id ?? ''),
        guildId: guild?.id ?? channel?.guild_id ?? undefined,
        channel,
        guild: guild ?? undefined,
    }
}

/**
 * Makes the values of a command's options by name.
 * Keeps values of the kind that the option takes, and leaves out the others.
 */
export function readArgs(
    options: readonly CommandOption[] | undefined,
    values: readonly DiscordOptionValue[] | undefined,
): CommandArgs {
    const args: CommandArgs = {}
    if (!options || !Array.isArray(values)) return args

    for (const option of options) {
        const given = values.find(value => value?.name === option.name)?.value
        const value = readArg(option.type ?? 'string', given)
        if (value !== undefined) args[option.name] = value
    }

    return args
}

function readArg(type: CommandOptionType, value: unknown) {
    switch (type) {
        case 'integer':
        case 'number': {
            const number =
                typeof value === 'string' && value.trim()
                    ? Number(value)
                    : value
            if (typeof number !== 'number' || !Number.isFinite(number)) return
            return type === 'integer' ? Math.trunc(number) : number
        }

        case 'boolean':
            if (typeof value === 'boolean') return value
            if (value === 'true') return true
            if (value === 'false') return false
            return

        default:
            if (typeof value === 'string') return value
            if (typeof value === 'number') return String(value)
    }
}

export function createCommandRegistry() {
    const entries = new Map<string, CommandEntry>()
    let runner: CommandRunner | undefined
    /** Lowest ID in use. The next command gets the one below it. */
    let lowestId: number | undefined

    function toDiscordCommand(entry: CommandEntry): DiscordCommand {
        const { command } = entry
        const description = {
            get: () => textOf(command.description),
            enumerable: true,
        }

        // Required options first, as Discord's own commands have them
        const options = [...(command.options ?? [])].sort(
            (a, b) => Number(!!b.isRequired) - Number(!!a.isRequired),
        )

        return Object.defineProperties(
            {
                name: command.name,
                untranslatedName: command.name,
                displayName: command.name,
                type: ChatCommandType,
                inputType: BuiltInInputType,
                applicationId: BuiltInSectionId,
                options: options.map(toDiscordOption),
                predicate(context: DiscordCommandContext) {
                    if (!command.isAvailable) return true

                    try {
                        return command.isAvailable(placeOf(context)) !== false
                    } catch {
                        return false
                    }
                },
                // Discord sends nothing for a command that returns nothing
                execute(
                    values: DiscordOptionValue[],
                    context: DiscordCommandContext,
                ) {
                    runner?.(entry, values, context)
                },
            } as DiscordCommand,
            {
                description,
                untranslatedDescription: description,
                displayDescription: description,
            },
        )
    }

    function toDiscordOption(option: CommandOption): DiscordCommandOption {
        const description = {
            get: () => textOf(option.description),
            enumerable: true,
        }

        const discord = {
            name: option.name,
            displayName: option.name,
            type: OptionTypes[option.type ?? 'string'],
            required: option.isRequired === true,
        } as DiscordCommandOption

        if (option.choices?.length)
            discord.choices = option.choices.map(({ name, value }) => {
                const label = { get: () => textOf(name), enumerable: true }

                return Object.defineProperties(
                    { value } as NonNullable<
                        DiscordCommandOption['choices']
                    >[0],
                    { name: label, displayName: label },
                )
            })
        for (const key of [
            'minValue',
            'maxValue',
            'minLength',
            'maxLength',
        ] as const)
            if (option[key] !== undefined) discord[key] = option[key]

        return Object.defineProperties(discord, {
            description,
            displayDescription: description,
        })
    }

    return {
        /**
         * Adds a command.
         *
         * @param owner ID of the plugin that the command belongs to.
         * @returns A function that takes the command away again.
         * @throws If the command is not complete, or its name is taken.
         */
        register(command: Command, owner?: string): () => void {
            checkCommand(command)

            const taken = entries.get(command.name)
            if (taken)
                throw new Error(
                    `The command "${command.name}" already exists` +
                        (taken.owner
                            ? `, from the plugin "${taken.owner}"`
                            : ''),
                )

            const entry = { command, owner } as CommandEntry
            entry.discord = toDiscordCommand(entry)
            entries.set(command.name, entry)

            return () => {
                if (entries.get(command.name) === entry)
                    entries.delete(command.name)
            }
        },

        /** Every command, in the order they were added. */
        getEntries: (): CommandEntry[] => [...entries.values()],

        get: (name: string) => entries.get(name),

        setRunner(run: CommandRunner | undefined) {
            runner = run
        },

        /**
         * Returns Discord's list of built-in commands with the registered ones added.
         *
         * @param builtIn The list that Discord made.
         * @param types Kinds of command that Discord asked for.
         * @param isOnlyText Whether Discord only wants commands that put text into the message.
         * @param all Every built-in command of Discord, if known, so that no ID is used twice.
         */
        addTo(
            builtIn: readonly { id?: string }[],
            types: unknown,
            isOnlyText: unknown,
            all: readonly { id?: string }[] = builtIn,
        ): readonly { id?: string }[] {
            if (!entries.size || isOnlyText === true) return builtIn

            const wanted = Array.isArray(types) ? types : [types]
            if (!wanted.includes(ChatCommandType)) return builtIn

            const known = [...all, ...builtIn]
            const taken = new Set(known.map(({ id }) => id))
            const added: DiscordCommand[] = []

            for (const { discord } of entries.values()) {
                // A command keeps its ID, unless Discord turns out to use that one itself
                if (discord.id === undefined || taken.has(discord.id)) {
                    lowestId = Math.min(lowestId ?? 0, lowestIdOf(known))
                    discord.id = String(--lowestId)
                }

                added.push(discord)
            }

            return [...builtIn, ...added]
        },
    }
}

/** Returns the lowest ID of Discord's commands, which are negative numbers counting down. */
function lowestIdOf(commands: readonly { id?: string }[]) {
    let lowest = 0

    for (const { id } of commands) {
        const number = Number(id)
        if (Number.isInteger(number) && number < lowest) lowest = number
    }

    return lowest
}

export type CommandRegistry = ReturnType<typeof createCommandRegistry>
