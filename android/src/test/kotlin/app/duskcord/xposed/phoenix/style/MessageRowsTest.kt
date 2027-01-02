package app.duskcord.xposed.phoenix.style

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class MessageRowsTest {
    private val views = HashMap<Int, KeptView>()
    private val rows = MessageRows(views)
    private val known = HashMap<Long, Long>()

    private fun view(id: Int, name: String? = null, kind: String = "view", user: Long = 0) {
        views[id] = KeptView(kind).also {
            it.name = name
            it.user = user
        }
    }

    private fun children(id: Int, vararg ids: Int) {
        views.getValue(id).children = ids
        for (child in ids) views.getValue(child).parent = id
    }

    /** A row with a picture of [user], or with a picture that tells no user. */
    private fun headed(row: Int, message: Long, user: Long) {
        view(row, "message-row")
        view(row + 1, "message.avatar:$message")
        view(row + 2)
        view(row + 3, kind = "image", user = user)
        view(row + 4, "message.author:$message", "text")
        view(row + 5, "message.content:$message")
        children(row + 2, row + 3)
        children(row + 1, row + 2)
        children(row, row + 1, row + 4, row + 5)
    }

    /** A row that goes on with the author of the row before it. */
    private fun plain(row: Int, message: Long) {
        view(row, "message-row")
        view(row + 1)
        view(row + 5, "message.content:$message")
        children(row, row + 1, row + 5)
    }

    private fun list(vararg items: Int) {
        view(LIST, kind = "list")
        children(LIST, *items)
    }

    private fun author(row: Int) = rows.author(row, rows.message(row)) { known[it] ?: 0 }

    @Test
    fun `the address of a picture tells its user`() {
        assertEquals(USER, MessageRows.userIn("https://cdn.discordapp.com/avatars/$USER/a1b2c3.webp?size=80"))
        assertEquals(USER, MessageRows.userIn("https://cdn.discordapp.com/guilds/900000000000000001/users/$USER/avatars/a1b2.png"))
        assertEquals(0L, MessageRows.userIn("https://cdn.discordapp.com/embed/avatars/3.png"))
        assertEquals(0L, MessageRows.userIn("https://cdn.discordapp.com/icons/$USER/a1b2.png"))
        assertEquals(0L, MessageRows.userIn("https://cdn.discordapp.com/avatars/$USER"))
        assertEquals(0L, MessageRows.userIn("https://example.org/avatars/12/a.png"), "Too short for an id of Discord")
        assertEquals(0L, MessageRows.userIn("https://example.org/avatars/someone-with-a-name/a.png"))
        assertEquals(0L, MessageRows.userIn("/avatars/"))
        assertEquals(0L, MessageRows.userIn(""))
        assertEquals(0L, MessageRows.userIn("/users//avatars/a"))
    }

    @Test
    fun `the name of a part tells its message`() {
        assertEquals(USER, MessageRows.messageIn("message.content:$USER"))
        assertEquals(5L, MessageRows.messageIn("message.author:5"))
        for (name in listOf(null, "", "message-row", "message.", "message.content", "message.content:", "message.content:a5", "message.content:5:6", "channel:5"))
            assertEquals(0L, MessageRows.messageIn(name), "$name")
    }

    @Test
    fun `the picture of a row tells who wrote its message`() {
        headed(10, 100, USER)
        list(10)

        assertEquals(100L, rows.message(10))
        assertEquals(USER, author(10))
        assertEquals(10, rows.above(13))
        assertNull(rows.above(LIST))
    }

    @Test
    fun `a row without a picture has the author of the row before it, whichever way the list goes`() {
        headed(10, 100, USER)
        plain(20, 101)
        plain(30, 102)
        headed(40, 103, OTHER)

        list(10, 20, 30, 40)
        assertEquals(listOf(USER, USER, USER, OTHER), listOf(10, 20, 30, 40).map(::author))

        // The newest message first, as in a list that starts at its end
        list(40, 30, 20, 10)
        assertEquals(listOf(USER, USER, USER, OTHER), listOf(10, 20, 30, 40).map(::author))
    }

    @Test
    fun `rows can be inside the children of the list`() {
        for ((item, row) in listOf(200 to 10, 210 to 20)) {
            view(item)
            view(item + 1)
            if (row == 10) headed(10, 100, USER) else plain(20, 101)
            children(item + 1, row)
            children(item, item + 1)
        }
        list(200, 210)

        assertEquals(USER, author(20))
    }

    @Test
    fun `what something else told of the message before counts too`() {
        plain(10, 100)
        plain(20, 101)
        list(10, 20)
        assertEquals(0L, author(20), "The row with the picture is not on screen")

        known[100] = OTHER
        assertEquals(OTHER, author(20))
        assertEquals(0L, author(10), "The message itself is the caller's to know")
    }

    @Test
    fun `a picture that tells no user tells none for the rows after it either`() {
        headed(10, 100, USER)
        headed(20, 101, 0)
        plain(30, 102)
        list(10, 20, 30)

        assertEquals(0L, author(20))
        assertEquals(0L, author(30))
    }

    @Test
    fun `the name of an author without a picture ends the search`() {
        headed(10, 100, USER)
        view(20, "message-row")
        view(21, "message.author:101", "text")
        view(25, "message.content:101")
        children(20, 21, 25)
        plain(30, 102)
        list(10, 20, 30)

        assertEquals(0L, author(20))
        assertEquals(0L, author(30))
    }

    @Test
    fun `a line between two days ends the search, and so does a row that shows no message`() {
        headed(10, 100, USER)
        view(20, "new-day")
        plain(30, 102)
        list(10, 20, 30)
        assertEquals(0L, author(30))

        view(20, "message-row")
        list(10, 20, 30)
        assertEquals(0L, author(30))
    }

    @Test
    fun `a row outside a list tells only what is in it`() {
        plain(10, 100)
        view(5)
        children(5, 10)
        assertEquals(0L, author(10))

        headed(20, 101, USER)
        assertEquals(USER, author(20))
    }

    @Test
    fun `a long row of messages is followed only so far`() {
        headed(1000, 100, USER)
        val items = ArrayList<Int>().apply { add(1000) }
        for (i in 1..60) {
            plain(1000 + i * 10, 100L + i)
            items += 1000 + i * 10
        }
        list(*items.toIntArray())

        assertEquals(USER, author(1000 + 40 * 10))
        assertEquals(0L, author(1000 + 41 * 10))
    }

    private companion object {
        const val LIST = 1
        const val USER = 123456789012345678L
        const val OTHER = 223456789012345678L
    }
}
