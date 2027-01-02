package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.discord.PhoenixMessages
import app.duskcord.xposed.phoenix.discord.Presences
import app.duskcord.xposed.phoenix.screens.FakeCore
import app.duskcord.xposed.phoenix.screens.FakeJava
import app.duskcord.xposed.phoenix.screens.JavaView
import app.duskcord.xposed.phoenix.screens.PhoenixScreens
import app.duskcord.xposed.phoenix.settings.EventAction
import app.duskcord.xposed.phoenix.settings.FakePageHost
import app.duskcord.xposed.phoenix.settings.SettingsScreen
import app.duskcord.xposed.phoenix.settings.Shows
import app.duskcord.xposed.phoenix.style.MessageMark
import app.duskcord.xposed.phoenix.style.PhoenixStyles
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * What the tests of plugins on Phoenix's own screens share: the real bundle, its layer and the plugins of the store in
 * the engine, the screens of the app around them, and stand-ins for Phoenix's core and its Java side that keep
 * Discord's own rules, see [FakeJava].
 *
 * The chat that the core draws here is built as Sunbird describes Phoenix's, see [World.chat]. Which views Discord's
 * Phoenix really has around its message box, only a phone tells.
 */
internal abstract class ScreenTest {
    class World(
        /** The plugins of the store that are installed, by their ids. */
        plugins: List<String> = emptyList(),
        ownPlugins: List<Pair<Map<*, *>, String>> = emptyList(),
        files: Map<String, String> = emptyMap(),
        /**
         * Whether the app is on the screen. After a push message it isn't, and the scripts run.
         */
        var isOpen: Boolean = true,
        /**
         * What Phoenix draws before the scripts run. On a phone this is its first screen, with the chat of the last time.
         * Without it, the first screen comes after the scripts and is empty.
         */
        before: (World.() -> Unit)? = null,
    ) {
        val app = FakeApp(ownPlugins = store(plugins) + ownPlugins).also { it.files += files }
        val table = FakePhoenix.phoenixTable()
        val java = FakeJava(table)
        val core = FakeCore(table)
        val lines = ArrayList<String>()
        val screens = PhoenixScreens({ lines += it }, { lines += it }) { app.now.toLong() }
        val styles = PhoenixStyles({ lines += it }, { lines += it }) { app.now.toLong() }

        /** The events that Duskcord handed to Phoenix's core. */
        val injected = ArrayList<ViewEvent>()

        /** What the core does when Duskcord hands it an event, as the test says. */
        var onInject: (ViewEvent) -> Unit = {}

        /** The files of the web that scripts can download here, by their address, and the addresses that were asked for. */
        val web = LinkedHashMap<String, String>()
        val downloads = ArrayList<String>()

        /** Whether a view of Duskcord's pages is on screen, for a test that says so itself. */
        var showing: Boolean? = null

        /** A dialog of Android on the screen. [answer] gets the index of the button that the user presses. */
        class Dialog(val title: String, val buttons: List<String>, val answer: (Int) -> Unit)

        /** The dialogs on the screen, by the numbers that the scripts gave them. */
        val dialogs = LinkedHashMap<Int, Dialog>()

        private val presences = Presences { users -> app.session.call(PhoenixMessages.MODULE, "presences", listOf(users)) }

        /** What plugins told Phoenix's core of messages themselves, each as the kind and the JSON of it. */
        val dispatched = ArrayList<Pair<String, String>>()

        private val ids = JsViews()
        private val work = ArrayList<Pair<Long, () -> Unit>>()

        /** Duskcord's pages, which open above a chat here. */
        val pages = SettingsScreen(table, FakePageHost(), { lines += it }, app.session, ids)

        /** The view that the chat hangs in: Phoenix's first view, or the main screen on the navigator of the app. */
        private var home = ROOT

        /** Whether the scripts run. */
        private var started = false

        init {
            screens.js = app.session
            screens.host = object : PhoenixScreens.Host {
                override fun send(ops: List<UiOp>) {
                    if (ops.isNotEmpty()) java.apply(UiOps.encode(ops))
                }

                override fun later(delayMs: Long, work: () -> Unit) {
                    this@World.work += (app.now.toLong() + delayMs) to work
                }

                override fun inject(body: ByteArray): Boolean {
                    val event = ViewEvent.decode(body) ?: error("Duskcord handed Phoenix an event that can't be read")
                    injected += event
                    onInject(event)
                    return true
                }

                override fun reserved(view: Int) = pages.keeps(view)
            }
            screens.start(table, ids, null, false)
            styles.start(table)

            app.phoenix = object : ViewSink {
                override fun batch(batch: JsBatch) {
                    if (!batch.graft) {
                        send(pages.jsBatch(batch, if (batch.page && pages.wantsApp) screens.appPages() else null))
                        return
                    }
                    val ops = screens.jsBatch(batch)
                    if (ops.isNotEmpty()) java.apply(UiOps.encode(ops))
                }

                override fun settled() = send(pages.jsSettled())
                override fun failed() = send(pages.jsFailed())
            }
            app.answer = { method, args ->
                when {
                    method.startsWith(VIEWS) -> mapOf("result" to views(method.removePrefix(VIEWS), args))
                    method == "duskcord.phoenix.fetch" -> mapOf("result" to download(args[0] as Map<*, *>))
                    method == "duskcord.phoenix.showing" -> mapOf("result" to (showing ?: (pages.shows == Shows.JS)))
                    method == "duskcord.phoenix.discord.presence" -> mapOf("result" to presences.of(args[0] as String))
                    method == "duskcord.phoenix.discord.devices" -> mapOf("result" to presences.own())
                    method == "duskcord.phoenix.closeAlert" -> {
                        // Android tells that the dialog closed, however that came
                        dialogs.remove(whole(args[0]))?.answer?.invoke(-1)
                        mapOf("result" to null)
                    }
                    method == "duskcord.phoenix.discord.add" -> {
                        dispatched += args[0] as String to args[1] as String
                        mapOf("result" to null)
                    }
                    method == "duskcord.phoenix.styles.mark" -> {
                        styles.mark(MessageMark.read(args.getOrNull(0)))
                        styles.refresh()?.let { java.apply(it) }
                        mapOf("result" to null)
                    }
                    else -> null
                }
            }
            if (before != null) {
                firstScreen()
                before()
            }
            app.answerLater = { method, args, complete ->
                (method == "duskcord.phoenix.alert").also { isDialog ->
                    if (isDialog) {
                        val buttons = (args[2] as List<*>).map { (it as Map<*, *>)["text"] as String }
                        val dialog = Dialog(args[0] as String, buttons) { complete(mapOf("result" to it)) }
                        if (isOpen) dialogs[whole(args[4])] = dialog else dialog.answer(NOT_SHOWN)
                    }
                }
            }
            assertTrue(app.start(), "The scripts failed: ${app.errors}")
            started = true
            settle()
            if (before == null) firstScreen()
        }

        private fun firstScreen() = core {
            create(ROOT)
            root(ROOT)
        }

        private fun whole(value: Any?) = (value as Number).toInt()

        private fun download(request: Map<*, *>): Map<String, Any?> {
            val address = request["url"] as String
            downloads += address
            val text = web[address] ?: return mapOf("error" to "The test has no such file", "kind" to "network")
            return mapOf("status" to 200, "url" to address, "headers" to mapOf("content-type" to "text/plain"), "text" to text)
        }

        /** Whether Duskcord's pages showed after the last batch. */
        private var showed = false

        /** Tells the scripts when Duskcord's pages come and when they left, as the bridge does for each batch. */
        private fun tellShowing() {
            val shows = pages.shows == Shows.JS
            if (shows != showed) app.session.showing(shows)
            showed = shows
        }

        /** Gives Phoenix what changed of Duskcord's pages, and then what its back button closes now, as the bridge does. */
        private fun send(ops: List<UiOp>) {
            tellShowing()
            if (ops.isNotEmpty()) java.apply(UiOps.encode(ops))
            val open = screens.pagesOpen(pages.open)
            if (open.isNotEmpty()) java.apply(UiOps.encode(open))
        }

        /** The methods of the screens for scripts, as `PhoenixMethods` answers them. */
        private fun views(name: String, args: List<Any?>): Any? = when (name) {
            "state" -> screens.status()
            "watch" -> screens.watch(args.getOrNull(0))
            "listen" -> screens.listen(args.getOrNull(0))
            "hide" -> screens.hide(args.getOrNull(0))
            "decide" -> screens.decide(whole(args[0]), args.getOrNull(1) == true)
            "describe" -> screens.describe(whole(args[0]), whole(args[1]))
            "path" -> screens.path(whole(args[0]), whole(args[1]))
            "send" -> screens.send(whole(args[0]), args[1] as String?, args[2] as String)
            "passTap" -> screens.passTap(whole(args[0]), args[1] == true)
            "text" -> screens.setText(whole(args[0]), args[1] as String, args.getOrNull(2)?.let(::whole) ?: (args[1] as String).length)
            "focus" -> screens.focus(whole(args[0]))
            "textOf" -> screens.textOf(whole(args[0]))
            "note" -> screens.note(whole(args[0]), args[1] as String)
            else -> error("The screens have no method $name")
        }

        /** What the core does a frame later, as it hears of an event on a thread of its own. */
        fun soon(work: () -> Unit) {
            this.work += (app.now.toLong() + STEP_MS) to work
        }

        /** Lets [ms] pass for the scripts and for the thread of Phoenix's core, which take turns. */
        fun settle(ms: Long = 1000) {
            var left = ms
            while (true) {
                app.settle(0.0)
                while (true) {
                    val due = work.filter { it.first <= app.now.toLong() }.minByOrNull { it.first } ?: break
                    work.remove(due)
                    due.second()
                }
                app.settle(0.0)
                if (left <= 0) break
                val step = minOf(left, STEP_MS)
                app.settle(step.toDouble())
                left -= step
            }
            assertEquals(emptyList(), java.rejected, "Phoenix refused a batch")
            assertEquals(emptyList(), java.problems)
            assertFalse(java.waitsForRedraw, "Phoenix asked its core to draw everything anew")
        }

        /** The bytes of a batch of Phoenix's core on their way to Phoenix's Java side, as the hook of `applyOps` passes them. */
        fun give(bytes: ByteArray) {
            val styled = styles.restyle(bytes, bytes.size)
            val rewrite = screens.read(bytes, bytes.size)
            rewrite?.before?.let { java.apply(it) }
            var batch = rewrite?.batch ?: bytes
            batch = pages.rewrite(batch, batch.size) ?: batch
            tellShowing()
            styled?.let { batch += it }
            rewrite?.after?.let { batch += it }
            val open = screens.pagesOpen(pages.open)
            if (open.isNotEmpty()) batch += UiOps.encodeMore(open)
            java.apply(batch)
        }

        /** A batch of Phoenix's core, and a moment for the scripts to look at it. */
        fun core(build: FakeCore.Batch.() -> Unit) {
            give(core.batch(build))
            if (started) settle(100)
        }

        /**
         * Phoenix's app around its chats, as the log of a phone listed it: a navigator above everything, with the main
         * screen as its only page. A chat that is drawn after this is in the main screen.
         */
        fun mainScreen() {
            core {
                create(
                    NAVIGATOR, "navigator", "index" to WireValue.I32(0),
                    "on" to WireValue.Arr(listOf(WireValue.Str("navigate"), WireValue.Str("appeared"))),
                )
                named(MAIN_PAGE, "main-screen")
                children(NAVIGATOR, MAIN_PAGE)
                children(ROOT, NAVIGATOR)
            }
            home = MAIN_PAGE
        }

        /** The pages on the navigator of the app, the one on top last. */
        val appPages: List<Int> get() = java.children(NAVIGATOR)

        /** The page that the navigator of the app shows. */
        val shownPage: Int get() = appPages[java.index(NAVIGATOR)]

        /** The list of messages. Phoenix's core asks it for presses on the rows, and for rows that the user holds. */
        private fun FakeCore.Batch.messageList() = create(MESSAGES, "list", "first" to WireValue.I32(0), "on" to events("rowPress", "rowLongPress"))

        fun events(vararg names: String) = WireValue.Arr(names.map { WireValue.Str(it) })

        /** Phoenix's windows hang beside everything else. */
        private fun FakeCore.Batch.windows(vararg windows: Int) = children(ROOT, if (home == ROOT) CHAT else NAVIGATOR, *windows)

        /**
         * The screen of a chat: the list of messages, and the bar with the message box. In the bar, above the row: the
         * bars for replies. In the row: the frame of the box, which holds the button for files, the box and the buttons
         * for gifts and emojis, each in a view of its own, and beside the frame the button that sends.
         */
        fun chat() = core {
            create(CHAT)
            messageList()
            named(BAR, "chat-input-container")
            named(BARS, "chat-input-bars")
            create(ROW)
            create(FRAME)
            create(ATTACH_SLOT)
            named(ATTACH, "composer.attachments")
            create(HOLDER)
            named(BOX, "composer", "input")
            create(GIFT_SLOT)
            named(GIFT, "composer.gift")
            create(EMOJI_SLOT)
            named(EMOJI, "composer.expressions")
            create(SEND_SLOT)
            named(SEND, "send")
            children(ATTACH_SLOT, ATTACH)
            children(HOLDER, BOX)
            children(GIFT_SLOT, GIFT)
            children(EMOJI_SLOT, EMOJI)
            children(SEND_SLOT, SEND)
            children(FRAME, ATTACH_SLOT, HOLDER, GIFT_SLOT, EMOJI_SLOT)
            children(ROW, FRAME, SEND_SLOT)
            children(BAR, BARS, ROW)
            children(CHAT, MESSAGES, BAR)
            children(home, CHAT)
        }

        /**
         * A chat with the names that the log of a phone with Discord 361.11 listed, in the order of that list: the bars
         * for replies stand beside the container, the buttons are in one frame with the box, and no view is named
         * `send`. How the views hang in each other there is a guess.
         */
        fun phoneChat() = core {
            create(CHAT)
            messageList()
            named(FLOATING, "composer-floating")
            named(ROOM, "composer-room")
            named(GREETING, "chat-input-greeting")
            named(BARS, "chat-input-bars")
            named(SUGGESTIONS, "suggestions")
            named(BAR, "chat-input-container")
            named(LARGE_SLOT, "emoji-suggestions-large-slot")
            named(FRAME, "composer-controls-frame")
            named(ATTACH, "composer.attachments")
            named(BOX, "composer", "input")
            named(GIFT, "composer.gift")
            named(EMOJI, "composer.expressions")
            named(KEYBOARD, "keyboard-slot")
            children(FRAME, ATTACH, BOX, GIFT, EMOJI)
            children(BAR, LARGE_SLOT, FRAME)
            children(ROOM, GREETING, BARS, SUGGESTIONS, BAR, KEYBOARD)
            children(FLOATING, ROOM)
            children(CHAT, MESSAGES, FLOATING)
            children(home, CHAT)
        }

        /**
         * The rows of these messages in the list of the chat, built as Sunbird describes them: a picture, and a column
         * with the author and the text. Each part has the id of its message in its name.
         */
        fun rows(vararg messages: String) = drawRows(messages, 0)

        /** More messages came to the list of the chat, after the ones that it has: the last of [messages]. */
        fun moreRows(vararg messages: String) = drawRows(messages, messages.size - 1)

        private fun drawRows(messages: Array<out String>, from: Int) = core {
            for ((index, message) in messages.withIndex().drop(from)) messageRow(rowOf(index), message)
            children(MESSAGES, *IntArray(messages.size, ::rowOf))
        }

        private fun FakeCore.Batch.messageRow(row: Int, message: String) {
            named(row, "message-row")
            create(row + LINE)
            named(row + AVATAR, "message.avatar:$message", "image")
            create(row + COLUMN)
            named(row + AUTHOR, "message.author:$message", "text")
            named(row + CONTENT, "message.content:$message")
            create(row + TEXT, "text", "text" to WireValue.Str("text of $message"))
            children(row + CONTENT, row + TEXT)
            children(row + COLUMN, row + AUTHOR, row + CONTENT)
            children(row + LINE, row + AVATAR, row + COLUMN)
            children(row, row + LINE)
        }

        private fun FakeCore.Batch.deleteRow(row: Int) =
            delete(row, row + LINE, row + AVATAR, row + COLUMN, row + AUTHOR, row + CONTENT, row + TEXT)

        /** Other messages take the place of all that the list has, as when another chat comes into it. */
        fun otherRows(vararg messages: String) = core {
            val before = java.children(MESSAGES).filter { it < OWN }
            val first = (before.maxOrNull() ?: 0) + rowOf(0)
            val rows = messages.indices.map { first + it * ROW_IDS }
            for ((row, message) in rows zip messages.toList()) messageRow(row, message)
            children(MESSAGES, *rows.toIntArray())
            before.forEach { deleteRow(it) }
        }

        /** A list of messages beside the chat: on a page of its own on the navigator of the app, or in a window of this [kind]. */
        fun elsewhere(kind: String, vararg messages: String) = core {
            create(ELSEWHERE, kind)
            create(ELSEWHERE_LIST, "list")
            val rows = IntArray(messages.size) { ELSEWHERE_LIST + 1 + it }
            for ((row, message) in rows zip messages) named(row, "message.content:$message")
            children(ELSEWHERE_LIST, *rows)
            children(ELSEWHERE, ELSEWHERE_LIST)
            if (kind == "view") {
                children(NAVIGATOR, MAIN_PAGE, ELSEWHERE)
                update(NAVIGATOR, "index" to WireValue.I32(1))
            } else {
                windows(ELSEWHERE)
            }
        }

        /** What [elsewhere] drew leaves. */
        fun leaveElsewhere() = core {
            val rows = java.children(ELSEWHERE_LIST).toIntArray()
            if (java.views.getValue(ELSEWHERE).kind == "view") {
                update(NAVIGATOR, "index" to WireValue.I32(0))
                children(NAVIGATOR, MAIN_PAGE)
            } else {
                windows()
            }
            delete(ELSEWHERE, ELSEWHERE_LIST, *rows)
        }

        /** Phoenix's core loaded these messages for the chat [channel], as `MessageReplies` tells it: the newest ones, or the ones around a message. */
        fun load(channel: String, vararg messages: String, around: String? = null) {
            val page = mapOf("limit" to 50, "around" to around)
            app.session.call(PhoenixMessages.MODULE, "loaded", listOf("load", channel, messages.joinToString(",", "[", "]"), page))
            settle(100)
        }

        /** Discord told who the user is and which chats there are, as `GatewayFeed` passes it on. */
        fun ready() {
            val user = mapOf("id" to "1", "username" to "dusk", "global_name" to "Dusk")
            val guild = mapOf("id" to "10", "name" to "Home", "member_count" to 42)
            val channel = mapOf("id" to "100", "type" to 0, "guild_id" to "10", "name" to "general")
            app.session.call(PhoenixMessages.MODULE, "ready", listOf(user, listOf(guild), listOf(channel)))
            settle(100)
        }

        /** Discord's gateway told something, as `GatewayFeed` passes it on. [data] is what it tells, as JSON. */
        fun gateway(kind: String, data: String) {
            app.session.call(PhoenixMessages.MODULE, "event", listOf(kind, """{"t":"$kind","s":2,"op":0,"d":$data}""", null))
            settle(100)
        }

        /** Discord's gateway told that the user [id] is online on these kinds of device, or on none. */
        fun online(id: String, vararg devices: Pair<String, String>) {
            val status = devices.firstOrNull()?.second ?: "offline"
            val each = devices.joinToString(",") { (device, on) -> "\"$device\":\"$on\"" }
            val data = """{"user":{"id":"$id"},"status":"$status","client_status":{$each}}"""
            presences.read("PRESENCE_UPDATE", """{"t":"PRESENCE_UPDATE","s":6,"op":0,"d":$data}""".toByteArray())
            settle(500)
        }

        /** Discord's gateway told on which kinds of device the user of this phone is online. */
        fun ownDevices(vararg devices: Pair<String, String>) {
            val list = devices.joinToString(",", "[", "]") { (device, on) -> """{"status":"$on","session_id":"s","client_info":{"client":"$device"}}""" }
            presences.read("SESSIONS_REPLACE", """{"t":"SESSIONS_REPLACE","s":7,"op":0,"d":$list}""".toByteArray())
            settle(500)
        }

        /** The row [index] of the list leaves, as when it scrolls off the screen or its message is deleted. */
        fun rowLeaves(index: Int) = core {
            val row = rowOf(index)
            children(MESSAGES, *java.children(MESSAGES).filter { it != row && it < OWN }.toIntArray())
            deleteRow(row)
        }

        private fun row(index: Int) = WireValue.Obj(listOf(table.key("index") to WireValue.I32(index), table.key("epoch") to WireValue.I64(3)))

        /** The user holds the message in the row [index] of the list, and Phoenix shows its menu. */
        fun hold(index: Int) {
            assertFalse(screens.take(ViewEvent(MESSAGES, table.key("rowLongPress"), row(index))), "The core has to hear it")
            settle(100)
            showMenu()
        }

        /** The user taps the message in the row [index] twice. Returns whether Duskcord kept that from the core. */
        fun doubleTap(index: Int): Boolean {
            // Phoenix only tells it of a list that asks for it
            if (WireValue.Str("rowDoubleTap") !in (java.prop(MESSAGES, "on") as WireValue.Arr).items) return false
            return screens.take(ViewEvent(MESSAGES, table.key("rowDoubleTap"), row(index))).also { settle(200) }
        }

        /** The user presses this button of the dialog on top. */
        fun answerDialog(button: String) {
            val (id, dialog) = dialogs.entries.last()
            dialogs.remove(id)
            dialog.answer(dialog.buttons.indexOf(button).also { assertTrue(it >= 0, "$button is none of ${dialog.buttons}") })
            settle(200)
        }

        /** Android closes the activity with its dialogs, as when the app needs to be drawn anew. */
        fun closeActivity() {
            val open = dialogs.values.toList()
            dialogs.clear()
            open.forEach { it.answer(NOT_SHOWN) }
            settle(200)
        }

        /** The user holds the message in the row [index], and its menu leaves before the scripts had a turn. */
        fun brush(index: Int) {
            assertFalse(screens.take(ViewEvent(MESSAGES, table.key("rowLongPress"), row(index))), "The core has to hear it")
            give(menuBatch())
            give(core.batch { endMenu() })
            settle(1000)
        }

        /** How often the menu of a message was on screen for the user to see: right after its batch, and a moment later. */
        var seenMenus = 0
            private set

        /** Phoenix's core shows the menu of a message: two groups of rows. With [edit] the user can change the message. */
        fun showMenu(edit: Boolean = false, reply: Boolean = true) {
            give(menuBatch(edit, reply))
            if (java.has(SHEET) && !java.hidden(SHEET)) seenMenus++
            settle(100)
            if (java.has(SHEET) && !java.hidden(SHEET)) seenMenus++
        }

        private fun menuBatch(edit: Boolean = false, reply: Boolean = true) = core.batch {
            create(SHEET, "sheet")
            create(MENU_SCROLL, "scroll")
            named(MENU, "message.actions.root")
            create(MENU_TOP)
            create(MENU_GROUPS)
            create(MENU_GROUP)
            if (edit) named(EDIT_ROW, "message.actions.edit")
            if (reply) named(REPLY_ROW, "message.actions.reply")
            named(COPY_ROW, "message.actions.copy_text")
            create(MENU_GROUP2)
            named(DELETE_ROW, "message.actions.delete")
            named(REPORT_ROW, "message.actions.report")
            children(MENU_GROUP, *listOfNotNull(EDIT_ROW.takeIf { edit }, REPLY_ROW.takeIf { reply }, COPY_ROW).toIntArray())
            children(MENU_GROUP2, DELETE_ROW, REPORT_ROW)
            children(MENU_GROUPS, MENU_GROUP, MENU_GROUP2)
            children(MENU, MENU_TOP, MENU_GROUPS)
            children(MENU_SCROLL, MENU)
            children(SHEET, MENU_SCROLL)
            windows(SHEET)
        }

        /** Phoenix's core takes the menu away, as after a press on one of its rows or after a swipe. */
        fun closeMenu() = core { endMenu() }

        private fun FakeCore.Batch.endMenu() {
            windows()
            val views = intArrayOf(
                SHEET, MENU_SCROLL, MENU, MENU_TOP, MENU_GROUPS, MENU_GROUP, EDIT_ROW, REPLY_ROW, COPY_ROW, MENU_GROUP2,
                DELETE_ROW, REPORT_ROW,
            )
            delete(*views.filter(java::has).toIntArray())
        }

        /** Duskcord's own sheets on the screen, the one on top last. */
        val sheets: List<JavaView> get() = java.own.filter { it.kind == "sheet" && it.parent != null }.sortedBy { it.id }

        /** The texts inside a view of Duskcord. */
        fun textsIn(view: JavaView): List<String> = java.tree(view.id).mapNotNull { java.text(it.id) }

        /**
         * The user presses the phone's back button. Phoenix closes the window on top by itself and tells it as after a
         * swipe. On a navigator, it goes back to the page below and tells that. Returns the name of what the button
         * closes.
         */
        fun back(): String? {
            val entry = java.pressBack() ?: return null
            if (entry.view >= OWN) swipeAway(entry.view)
            if (java.views[entry.view]?.kind == "navigator") {
                val index = WireValue.I32(java.index(entry.view) - 1)
                java.views.getValue(entry.view).props[table.key("index")] = index
                coreWentBack = !event(entry.view, "navigate", WireValue.Obj(listOf(table.key("index") to index)))
                settle(100)
            }
            return entry.name
        }

        /** Whether Phoenix's core heard that its navigator went back, after the last press on the back button there. */
        var coreWentBack = false
            private set

        /** The user swipes the window [id] of Duskcord away. Phoenix closes it and tells that it did. */
        fun swipeAway(id: Int) {
            assertTrue(event(id, "dismiss"))
            settle(100)
        }

        /** An event of a view, on the way that it takes in the app. Returns whether Duskcord kept it from the core. */
        fun event(view: Int, name: String, payload: WireValue = WireValue.Obj(emptyList())): Boolean {
            val event = ViewEvent(view, table.key(name), payload)
            if (screens.take(event)) return true
            when (val action = pages.take(event)) {
                EventAction.Pass -> return false
                EventAction.Swallow -> Unit
                else -> send(pages.perform(action))
            }
            return true
        }

        private val layout = FakeLayout(java, table)

        /** Phoenix lays Duskcord's views out, and tells the ones that ask how large they are, until nothing changes. */
        fun layOut() {
            repeat(MAX_LAYOUTS) {
                val news = layout.news()
                if (news.isEmpty()) return
                for ((view, name, payload) in news) if (java.has(view)) event(view, name, payload)
                settle(50)
            }
            error("The layout never comes to rest")
        }

        /** The user scrolls the view [view] of Duskcord to a place. */
        fun scrollTo(view: JavaView, place: Double) {
            val (id, name, payload) = layout.scrollTo(view, place) ?: error("The view ${view.id} didn't move or nobody asks where it is")
            event(id, name, payload)
            settle(50)
            layOut()
        }

        /** Where the view [view] is scrolled to. */
        fun placeOf(view: JavaView): Double = layout.placeOf(view)

        /** The user leaves the chat. */
        fun leaveChat() = core {
            children(ROOT)
            delete(
                CHAT, MESSAGES, BAR, BARS, ROW, FRAME, ATTACH_SLOT, ATTACH, HOLDER, BOX, GIFT_SLOT, GIFT, EMOJI_SLOT, EMOJI,
                SEND_SLOT, SEND,
            )
        }

        /** A second chat over the first, such as a thread, with a bar of its own that has no place for replies. */
        fun thread() = core {
            create(CHAT2)
            named(BAR2, "chat-input-container")
            create(ROW2)
            create(HOLDER2)
            named(BOX2, "composer", "input")
            create(SEND_SLOT2)
            named(SEND2, "send")
            children(HOLDER2, BOX2)
            children(SEND_SLOT2, SEND2)
            children(ROW2, HOLDER2, SEND_SLOT2)
            children(BAR2, ROW2)
            children(CHAT2, BAR2)
            children(ROOT, CHAT, CHAT2)
        }

        /** The user goes back to the chat below. */
        fun leaveThread() = core {
            children(ROOT, CHAT)
            delete(CHAT2, BAR2, ROW2, HOLDER2, BOX2, SEND_SLOT2, SEND2)
        }

        /** The list of channels, with the row of [channel]. */
        fun channelList(channel: String) = core {
            create(LIST)
            named(CHANNEL_ROW, "navigation.channel:$channel")
            children(LIST, CHANNEL_ROW)
            children(ROOT, LIST)
        }

        /** The app saw a request of Phoenix's core for a chat, which it tells the scripts as `ChannelHints` does. */
        fun hint(kind: String, channel: String) {
            app.session.call(PhoenixMessages.MODULE, "channel", listOf(kind, channel))
            settle(100)
        }

        /** What the plugin [TELLER] shows in each chat bar. */
        val tellers: List<String> get() = ownTexts.filter { it.startsWith("chat=") }

        /** What hangs on top of Phoenix's screen beside a window of a question. */
        private fun top(): IntArray = if (java.has(SHEET)) intArrayOf(SHEET) else intArrayOf()

        /** The user holds a message, and Phoenix shows its menu. */
        fun menu() = core {
            create(SHEET, "sheet")
            named(MENU, "message.actions.root")
            named(DELETE_ROW, "message.actions.delete")
            children(MENU, DELETE_ROW)
            children(SHEET, MENU)
            windows(SHEET)
        }

        /** How often the question was on screen for the user to see: right after its batch, and a moment later. */
        var seenQuestions = 0
            private set

        /** Phoenix asks whether to delete the message, in a window of its own. */
        fun question() {
            val bytes = core.batch {
                create(MODAL, "modal")
                named(QUESTION, "alert-scroll:delete-message-$MESSAGE", "scroll")
                create(BUTTONS)
                named(YES, "alert-action:delete")
                named(NO, "alert-action:cancel")
                children(BUTTONS, YES, NO)
                children(QUESTION, BUTTONS)
                children(MODAL, QUESTION)
                windows(*top(), MODAL)
            }
            give(bytes)
            if (java.has(MODAL) && !java.hidden(MODAL)) seenQuestions++
            settle(300)
            if (java.has(MODAL) && !java.hidden(MODAL)) seenQuestions++
        }

        /** Phoenix takes its question away, as after a press on one of its buttons. */
        fun closeQuestion() = give(
            core.batch {
                windows(*top())
                delete(MODAL, QUESTION, BUTTONS, YES, NO)
            },
        )

        /** The user types, so the message box holds [text]. */
        fun type(text: String, box: Int = BOX) {
            val payload = WireValue.Obj(listOf(table.key("text") to WireValue.Str(text)))
            assertFalse(screens.take(ViewEvent(box, table.key("changeText"), payload)), "The core has to hear what the user types")
            settle(100)
        }

        /** The user puts the caret into the message box, or marks a part of the text. */
        fun caret(start: Int, end: Int = start) {
            val at = listOf("start" to start, "end" to end).map { (key, value) -> table.key(key) to WireValue.I32(value) }
            assertFalse(screens.take(ViewEvent(BOX, table.key("selectionChange"), WireValue.Obj(at))))
            settle(100)
        }

        /** What Duskcord put into the message box last: the text and the place of the caret. */
        val written: Pair<String, Int>?
            get() = (java.prop(BOX, "forceValue") as? WireValue.Obj)?.let { forced ->
                (forced.field(table.key("text")) as WireValue.Str).value to (forced.field(table.key("start")) as WireValue.I32).value
            }

        /** The user presses a view. Returns whether Duskcord kept the press from the core. */
        fun press(view: Int): Boolean = event(view, "press").also { settle(100) }

        /** The views of Duskcord that show inside the view [id] of Phoenix, with everything inside them. */
        fun ownIn(id: Int): List<JavaView> = java.children(id).filter { it >= OWN }.flatMap { java.tree(it) }

        /** The texts that views of Duskcord show anywhere on Phoenix's screen. */
        val ownTexts: List<String> get() = java.own.mapNotNull { java.text(it.id) }

        fun label(view: JavaView): String? = (view.props[table.key("accessibilityLabel")] as? WireValue.Str)?.value

        /** The view of Duskcord with the label [label], by the id that Phoenix knows it by. */
        fun labelled(label: String): JavaView? = java.own.firstOrNull { label(it) == label }

        val errors: List<String> get() = app.errors

        /** What Duskcord itself says of the errors, without the line that React adds for each one that it caught. */
        val failures: List<String> get() = errors.filterNot { it.startsWith("A view failed to render: ") }
    }

    companion object {
        const val VIEWS = "duskcord.phoenix.views."
        const val STEP_MS = 50L
        const val MAX_LAYOUTS = 30
        const val OWN = 0x5000_0000

        const val ROOT = 1
        const val CHAT = 2
        const val NAVIGATOR = 7
        const val MAIN_PAGE = 8
        const val MESSAGES = 10
        const val BAR = 20
        const val BARS = 21
        const val ROW = 22
        const val FRAME = 23
        const val ATTACH_SLOT = 24
        const val ATTACH = 25
        const val HOLDER = 26
        const val BOX = 27
        const val GIFT_SLOT = 28
        const val GIFT = 29
        const val EMOJI_SLOT = 30
        const val EMOJI = 31
        const val SEND_SLOT = 32
        const val SEND = 33

        const val SHEET = 40
        const val MENU = 41
        const val DELETE_ROW = 42
        const val MODAL = 50
        const val QUESTION = 51
        const val BUTTONS = 52
        const val YES = 53
        const val NO = 54
        const val MESSAGE = "1234567890123456789"

        const val CHAT2 = 60
        const val BAR2 = 61
        const val ROW2 = 62
        const val HOLDER2 = 63
        const val BOX2 = 64
        const val SEND_SLOT2 = 65
        const val SEND2 = 66

        const val MENU_SCROLL = 43
        const val MENU_TOP = 44
        const val MENU_GROUPS = 45
        const val MENU_GROUP = 46
        const val MENU_GROUP2 = 47
        const val REPLY_ROW = 48
        const val COPY_ROW = 49
        const val REPORT_ROW = 39
        const val EDIT_ROW = 38

        /** The views of a row in the list of messages, each by its distance from the row. */
        const val LINE = 1
        const val AVATAR = 2
        const val COLUMN = 3
        const val AUTHOR = 4
        const val CONTENT = 5
        const val TEXT = 6

        /** The view of the row at [index] of the list. */
        fun rowOf(index: Int) = 1000 + index * ROW_IDS
        const val ROW_IDS = 10

        const val ELSEWHERE = 90
        const val ELSEWHERE_LIST = 91

        /** A message as Discord tells of it. The user of the tests has the id 1, see [World.ready]. */
        fun said(id: String, text: String, channel: String = "100", edited: String? = null, author: String = "2", flags: Int = 0) =
            """{"id":"$id","channel_id":"$channel","type":0,"content":${PlainJson.write(text)},"author":{"id":"$author","username":"other","global_name":"Other"},"timestamp":"2027-01-02T00:00:00.000000+00:00","edited_timestamp":${edited?.let { "\"$it\"" }},"attachments":[],"embeds":[],"mentions":[],"mention_roles":[],"mention_everyone":false,"flags":$flags,"pinned":false,"tts":false}"""

        /** The settings that the plugin [id] finds at its start, for the files of a [World]. */
        fun settings(id: String, json: String) = mapOf("/data/files/duskcord/plugins/storage/$id/storage.json" to json)

        const val LIST = 70
        const val CHANNEL_ROW = 71

        /** What the app answers for a dialog without an activity. */
        const val NOT_SHOWN = -2

        const val FLOATING = 80
        const val ROOM = 81
        const val GREETING = 82
        const val SUGGESTIONS = 83
        const val LARGE_SLOT = 84
        const val KEYBOARD = 85

        /**
         * A plugin that shows above the message box what a chat bar tells plugins: the channel of its chat, the open
         * channel that Discord's store answers, and the text of the message box that the store of drafts answers.
         */
        val TELLER: Pair<Map<*, *>, String> = mapOf(
            "id" to "test.teller",
            "name" to "Teller",
            "description" to "A plugin of the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            var finders = duskcord.discord.utils.modules.finders;
            var React = duskcord.react.React;
            var stores = {};
            function Teller(props) {
                var force = React.useReducer(function (n) { return n + 1; }, 0)[1];
                React.useEffect(function () {
                    var all = [stores.SelectedChannelStore, stores.DraftStore];
                    all.forEach(function (store) { store.addChangeListener(force); });
                    return function () { all.forEach(function (store) { store.removeChangeListener(force); }); };
                }, []);
                var id = props.channel.id;
                var text = "chat=" + id + " open=" + stores.SelectedChannelStore.getChannelId() + " draft=" + stores.DraftStore.getDraft(id, 0);
                return React.createElement(duskcord.react.ReactNative.Text, null, text);
            }
            exports.default = plugin({
                start: function (api) {
                    ["SelectedChannelStore", "DraftStore"].forEach(function (name) {
                        api.cleanup(duskcord.discord.flux.getStore(name, function (store) { stores[name] = store; }));
                    });
                    var path = "modules/chat_input/native/ChatInputContextBar.tsx";
                    api.cleanup(finders.getModuleWithImportedPath(path, function (module) {
                        api.cleanup(duskcord.react.jsxRuntime.insteadJSX(module.default, function (args, jsx) {
                            return jsx(Teller, { channel: args[1].channel }, args[2]);
                        }));
                    }));
                }
            });
            return exports;
            })()
        """.trimIndent()

        /** A plugin of the tests whose start runs [body], with Discord's React as `React` and the API as `api`. */
        fun plugin(id: String, body: String): Pair<Map<*, *>, String> = mapOf(
            "id" to id,
            "name" to id,
            "description" to "A plugin of the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            var React = duskcord.react.React;
            function toast(text) { duskcord.discord.actions.ToastActionCreators.open({ key: text, content: text }); }
            /** Puts a row at the end of Duskcord's section in the settings. */
            function addRow(api, key, useTitle) {
                var settings = duskcord.discord.modules.settings;
                api.cleanup(settings.onSettingsModulesLoaded(function () {
                    api.cleanup(settings.registerSettingsItem(key, { type: "static", parent: null, useTitle: useTitle }));
                    api.cleanup(settings.addSettingsItemToSection("DUSKCORD", key));
                    settings.refreshSettings();
                }));
            }
            exports.default = plugin({
                start: function (api) {
                    $body
                }
            });
            return exports;
            })()
        """.trimIndent()

        /** A plugin with a row in Duskcord's section of the settings. Its toasts tell when the row comes and when it goes. */
        val SECTION_ROW = plugin(
            "test.section",
            """
            function useTitle() {
                React.useEffect(function () {
                    toast("the row came");
                    return function () { toast("the row went"); };
                }, []);
                return "A row of the tests";
            }
            addRow(api, "TEST_ROW", useTitle);
            """,
        )

        /** The plugins of the store with these ids, as `:bundle` built them. */
        fun store(ids: List<String>): List<Pair<Map<*, *>, String>> {
            if (ids.isEmpty()) return emptyList()
            val built = FakeApp.builtPlugins().associateBy { it.first["id"] as String }
            return ids.map { built[it] ?: error("The store has no plugin $it, only ${built.keys}") }
        }

        /** A plugin that leaves one of Discord's buttons of the chat bar out, as Clean Chat Bar does. */
        fun hider(file: String): Pair<Map<*, *>, String> = mapOf(
            "id" to "test.hider",
            "name" to "Hider",
            "description" to "A plugin of the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            var finders = duskcord.discord.utils.modules.finders;
            var path = "modules/chat_input/native/action_buttons/$file.tsx";
            exports.default = plugin({
                start: function (api) {
                    api.cleanup(finders.getModuleWithImportedPath(path, function (module) {
                        api.cleanup(duskcord.react.jsxRuntime.insteadJSX(module.default, function () { return null; }));
                    }));
                }
            });
            return exports;
            })()
        """.trimIndent()
    }
}
