import { createCommandRegistry } from './registry'
import type { Command } from './command'

export type * from './command'

/** Commands of Duskcord and its plugins. */
export const registry = createCommandRegistry()

/**
 * Adds a slash command that shows next to Discord's own built-in commands.
 *
 * The command runs on the phone, and no request goes to Discord's servers for it, unless the command itself sends
 * a message. Discord's own analytics count a command that the user picks, which the No Track plugin stops.
 *
 * @returns A function that takes the command away again.
 * @throws If the command is not complete, or its name is taken.
 *
 * @example
 * ```ts
 * const unregister = registerCommand({
 *     name: 'roll',
 *     description: 'Rolls a die',
 *     options: [{ name: 'sides', description: 'Sides of the die', type: 'integer' }],
 *     execute({ args, reply }) {
 *         const sides = Number(args.sides ?? 6)
 *         reply(`You rolled ${1 + Math.floor(Math.random() * sides)}`)
 *     },
 * })
 * ```
 */
export function registerCommand(command: Command): () => void {
    return registry.register(command)
}

/** Returns every registered command with the ID of the plugin it belongs to, if any. */
export const getCommands = () =>
    registry.getEntries().map(({ command, owner }) => ({ command, owner }))
