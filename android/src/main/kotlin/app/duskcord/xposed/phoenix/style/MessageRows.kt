package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.discord.MessageFactsReader
import app.duskcord.xposed.phoenix.wire.WireValue

/** What [PhoenixStyler] keeps of a view of Phoenix's core. */
internal class KeptView(val kind: String) {
    var parent = NONE
    var children = EMPTY
    var name: String? = null

    /** The user whose profile picture a picture shows, by its address, or 0. */
    var user = 0L

    /** What the core gave the props that a style may set, by their keys. */
    var core: HashMap<Int, WireValue>? = null

    /** What the styles give the view now, by the keys of the props. */
    var styled: Map<Int, WireValue> = emptyMap()

    companion object {
        const val NONE = -1
        val EMPTY = IntArray(0)
    }
}

/**
 * Reads the rows of Phoenix's chat: which message a row shows, and who wrote it, as far as the rows on screen tell.
 *
 * Phoenix names every row `message-row`, and the parts in it after the message, such as `message.content:<id>`. The
 * address of the picture beside a message holds the id of its author. A row without a picture goes on with the
 * author of the row before it. So the rows alone tell who wrote most messages on screen, also the ones that Phoenix
 * draws from its own cache, of which nothing else comes past Duskcord.
 *
 * [views] are all views that Phoenix has now, by their ids.
 */
internal class MessageRows(private val views: Map<Int, KeptView>) {
    /** The views of a row that are still to look at, with how far below the row each one is. */
    private val ids = IntArray(ROW_VIEWS)
    private val depths = IntArray(ROW_VIEWS)

    /** The row of a message that [id] is or is in, or null. */
    fun above(id: Int): Int? {
        var at = id
        repeat(ROW_DEPTH + 1) {
            val view = views[at] ?: return null
            if (view.name == ROW) return at
            at = view.parent
        }
        return null
    }

    /** The message that [row] shows: the one of the first part in it that is named after a message, or 0. */
    fun message(row: Int): Long {
        var message = 0L
        look(row) { _, view ->
            message = messageIn(view.name)
            message != 0L
        }
        return message
    }

    /**
     * Who wrote [message], which [row] shows, or 0 if the rows don't tell. [known] gives the author of a message that
     * something else told, or 0.
     */
    fun author(row: Int, message: Long, known: (Long) -> Long): Long {
        val own = picture(row)
        if (own != NO_PICTURE) return own

        val item = itemOf(row) ?: return 0
        val items = views[views.getValue(item).parent]?.children ?: return 0
        val at = items.indexOf(item)
        // Which way the list goes, its messages tell: an older message has a smaller id
        for (step in STEPS) {
            var younger = message
            var next = at + step
            var left = MAX_GROUP
            while (next in items.indices && left-- > 0) {
                // A line with a date ends a group of messages, and the next message has a picture again
                val above = rowIn(items[next]) ?: break
                val older = message(above)
                if (older == 0L || older >= younger) break
                known(older).let { if (it != 0L) return it }
                picture(above).let { if (it != NO_PICTURE) return it }
                younger = older
                next += step
            }
            if (younger != message) return 0
        }
        return 0
    }

    /**
     * The user that the picture in [row] shows. 0 if the picture tells none, as for a user without a picture of their
     * own, and [NO_PICTURE] for a row that has no picture and no name of an author.
     */
    private fun picture(row: Int): Long {
        var found = NO_PICTURE
        look(row) { id, view ->
            val name = view.name
            when {
                name == null -> false
                name.startsWith(AVATAR) -> {
                    found = userBelow(id, 0)
                    true
                }

                name.startsWith(AUTHOR) -> {
                    found = 0L
                    false
                }

                else -> false
            }
        }
        return found
    }

    private fun userBelow(id: Int, depth: Int): Long {
        val view = views[id] ?: return 0
        if (view.user != 0L || depth >= PICTURE_DEPTH) return view.user
        for (child in view.children) {
            if (views[child]?.parent == id) userBelow(child, depth + 1).let { if (it != 0L) return it }
        }
        return 0
    }

    /** The child of the list that [row] is or is in, or null for a row outside a list. */
    private fun itemOf(row: Int): Int? {
        var item = row
        repeat(ITEM_DEPTH + 1) {
            val parent = views[item]?.parent ?: return null
            if (views[parent]?.kind == LIST) return item
            item = parent
        }
        return null
    }

    /** The row of a message that [item] is or holds, or null for another child of a list. */
    private fun rowIn(item: Int): Int? {
        if (views[item]?.name == ROW) return item
        var row: Int? = null
        look(item, ITEM_DEPTH) { id, view ->
            if (view.name == ROW) row = id
            row != null
        }
        return row
    }

    /** Gives [take] the views below [root] in the order of the screen, until it returns true. */
    private inline fun look(root: Int, maxDepth: Int = ROW_DEPTH, take: (id: Int, view: KeptView) -> Boolean) {
        var size = 0
        var left = ROW_VIEWS
        ids[size] = root
        depths[size++] = 0
        while (size > 0 && left-- > 0) {
            val next = ids[--size]
            val depth = depths[size]
            val view = views[next] ?: continue
            if (depth > 0 && take(next, view)) return
            if (depth >= maxDepth) continue
            val children = view.children
            for (i in children.indices.reversed()) {
                if (size >= ROW_VIEWS) break
                val child = children[i]
                // A view that moved to another parent since is not below this one anymore
                if (views[child]?.parent != next) continue
                ids[size] = child
                depths[size++] = depth + 1
            }
        }
    }

    companion object {
        /** The name of the row of a message in Phoenix's chat, and the starts of the names of the parts in it. */
        const val ROW = "message-row"
        const val PART = "message."
        private const val AVATAR = "message.avatar:"
        private const val AUTHOR = "message.author:"

        /** The kind of the view that holds the rows. */
        private const val LIST = "list"

        /** What [picture] gives for a row that goes on with the author of the row before it. */
        private const val NO_PICTURE = -1L

        /** How far below a row its parts sit at most, and how many views of a row are looked at for them. */
        private const val ROW_DEPTH = 8
        private const val ROW_VIEWS = 96

        /** How far the picture sits below the view that is named after it, and a row below the child of the list. */
        private const val PICTURE_DEPTH = 4
        private const val ITEM_DEPTH = 3

        /** How many rows one author writes in a row before a picture comes again. */
        private const val MAX_GROUP = 40

        private val STEPS = intArrayOf(-1, 1)

        /** The message that a view shows a part of, by its name `message.<part>:<id>`, or 0. */
        fun messageIn(name: String?): Long {
            if (name == null || !name.startsWith(PART)) return 0L
            val colon = name.indexOf(':', PART.length)
            return if (colon < 0) 0L else MessageFactsReader.id(name.substring(colon + 1))
        }

        /**
         * The user in the address of a profile picture, or 0 for every other address. Discord has
         * `/avatars/<user>/<picture>`, and for a picture in one server
         * `/guilds/<server>/users/<user>/avatars/<picture>`.
         */
        fun userIn(address: String): Long {
            val at = address.indexOf(AVATARS)
            if (at < 0) return 0
            val user = address.lastIndexOf(USERS, at)
            val id = if (user >= 0) {
                address.substring(user + USERS.length, at)
            } else {
                val from = at + AVATARS.length
                val to = address.indexOf('/', from)
                if (to < 0) return 0
                address.substring(from, to)
            }
            return if (id.length < MIN_ID_DIGITS) 0 else MessageFactsReader.id(id)
        }

        private const val AVATARS = "/avatars/"
        private const val USERS = "/users/"

        /** The first ids that Discord gave have this many digits. */
        private const val MIN_ID_DIGITS = 15
    }
}
