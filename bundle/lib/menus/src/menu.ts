import type { UiIcon } from '@duskcord/ui'

/** Menus of Discord that take more items. */
export type MenuKind = 'message' | 'user' | 'channel' | 'guild'

/** Message that the user pressed long on. */
export interface MessageMenuContext {
    /** Discord's own record of the message. */
    message: unknown
    messageId: string
    /** Discord's own record of the channel. */
    channel: unknown
    channelId: string
    /** Nothing in a direct message. */
    guildId?: string
    /** ID of the user who wrote the message. */
    authorId?: string
    content: string
}

/** User whose profile is open. */
export interface UserMenuContext {
    /** Discord's own record of the user. */
    user: unknown
    userId: string
    /** Channel that the profile was opened from, if any. */
    channel?: unknown
    channelId?: string
    guildId?: string
}

/** Channel or thread that the user pressed long on. */
export interface ChannelMenuContext {
    /** Discord's own record of the channel. */
    channel: unknown
    channelId: string
    /** Nothing for a direct message. */
    guildId?: string
}

/** Server whose menu is open. */
export interface GuildMenuContext {
    /** Discord's own record of the server. */
    guild: unknown
    guildId: string
}

export interface MenuContexts {
    message: MessageMenuContext
    user: UserMenuContext
    channel: ChannelMenuContext
    guild: GuildMenuContext
}

export interface MenuItem<Context> {
    /** Tells the items of one plugin apart. */
    id: string
    /** Text of the item, or a function that makes it for what the menu is about. */
    label: string | ((context: Context) => string)
    icon?: UiIcon
    /** `danger` is for an action that deletes or can't be undone. */
    kind?: 'default' | 'danger'
    /**
     * Items with a lower number come first.
     * @default 0
     */
    order?: number
    /** Leaves the item out of a menu where it gives `false`. */
    isVisible?(context: Context): boolean
    /** Runs after a press, when the menu has closed. */
    onPress(context: Context): void
}
