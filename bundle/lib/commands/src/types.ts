import type { Command } from './command'

/** Slash commands of one plugin. */
export interface PluginCommands {
    /**
     * Adds a slash command that shows next to Discord's own built-in commands.
     * The command goes away when the plugin stops.
     *
     * @returns A function that takes the command away earlier.
     * @throws If the command is not complete, or its name is taken.
     */
    register(command: Command): () => void
}

declare module '@duskcord/plugins/types' {
    export interface UnscopedPreInitPluginApi {
        commands: typeof import('@duskcord/commands')
    }

    export interface InitPluginApi<O extends PluginApiExtensionsOptions> {
        /** Slash commands of the plugin. */
        commands: PluginCommands
    }
}
