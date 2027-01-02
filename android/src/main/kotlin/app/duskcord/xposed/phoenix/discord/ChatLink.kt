package app.duskcord.xposed.phoenix.discord

/**
 * The address of a chat or of a message in it, as Discord's own links have it.
 *
 * In the other client a plugin calls a function of Discord to go to a message. Phoenix does that in its core, where no
 * script reaches. But its main activity takes Discord's links, as when the user taps one in another app. So Duskcord
 * hands it such a link for a plugin. Phoenix opens the chat and loads its messages, and Duskcord sends no request. See
 * `bundle/phoenix/discord/jumps.ts`.
 *
 * The address is built from ids alone, so a script can't have the activity open anything else.
 */
internal object ChatLink {
    /** Android's `\d` takes the digits of every writing. */
    private val ID = Regex("[0-9]{1,20}")

    /**
     * Null if one of them is no id. Without a [guild] the chat is outside every server. Without a [channel] the link
     * goes to the server, or to the list of direct messages.
     */
    fun of(guild: Any?, channel: Any?, message: Any?): String? {
        if (channel == null && message != null) return null
        if (listOf(guild, channel, message).any { it != null && !(it is String && it.matches(ID)) }) return null
        return listOfNotNull("https://discord.com/channels", guild ?: "@me", channel, message).joinToString("/")
    }
}
