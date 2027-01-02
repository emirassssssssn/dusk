package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.settings.Shows
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Where the sheets and the questions of plugins show while pages of Duskcord come and go above a chat. */
internal class EngineOverlaysTest : ScreenTest() {
    /** A chat of Phoenix, and the plugin that does what a message tells it. */
    private fun chat() = World(ownPlugins = listOf(commands())).also {
        it.mainScreen()
        it.chat()
    }

    private fun World.tell(command: String) {
        gateway("MESSAGE_CREATE", said("1", command))
        settle(500)
    }

    private val World.questions get() = dialogs.values.map { it.title }

    @Test
    fun `a question over a chat is a dialog of Android`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("ask")

        assertEquals(listOf("Restart now?"), world.questions)
        assertEquals(emptyList(), world.sheets)
        world.answerDialog("Yes")
        assertEquals(listOf("yes", "the question is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question that a page asks as it closes is a dialog too`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("open page")
        assertEquals(emptyList(), world.errors)
        assertEquals(Shows.JS, world.pages.shows)

        world.tell("close page, ask")
        assertEquals(Shows.NOTHING, world.pages.shows)
        assertEquals(listOf("Restart now?"), world.questions)
        assertEquals(emptyList(), world.sheets)
        world.answerDialog("Yes")
        assertEquals(listOf("yes", "the question is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question on a page stays there while the page does`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("open page")
        world.tell("ask")

        assertEquals(emptyList(), world.questions)
        assertTrue("Restart now?" in world.textsIn(world.sheets.single()))
        // One page for another, in the same moment
        world.tell("close page, open page")
        assertEquals(emptyList(), world.questions)
        assertTrue("Restart now?" in world.textsIn(world.sheets.single()))
        assertEquals(emptyList(), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `the sheet of a page that closes by itself goes on over the chat`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("open page")
        world.tell("sheet")
        assertTrue(world.sheets.single().parent != ROOT, "It hangs on the page")

        world.tell("close page")
        assertEquals(ROOT, world.sheets.single().parent)
        assertEquals(emptyList(), world.app.toasts)
        assertEquals("sheet", world.back())
        assertEquals(listOf("the sheet is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a dialog of Android stays when Phoenix has no place for a sheet`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("ask")
        world.tell("sheet")
        assertEquals(1, world.sheets.size)

        world.screens.failed(IllegalStateException("for the test"))
        world.settle()
        assertEquals(emptyList(), world.sheets)
        assertEquals(listOf("Restart now?"), world.questions)
        world.answerDialog("Yes")
        assertEquals(listOf("the sheet is gone", "yes", "the question is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question waits for the app when a push message started it`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(commands(first = "commands.ask(); commands.sheet();")), isOpen = false)

        // The first screen of Phoenix came after the scripts
        world.settle()
        assertEquals(listOf("Restart now?", "the sheet"), world.sheets.flatMap { world.textsIn(it) }.filter { it != "Yes" })
        assertEquals(emptyList(), world.app.toasts)
        world.press(assertNotNull(world.labelled("Yes")).id)
        assertEquals(listOf("yes", "the question is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question stays when Android closes the activity with its dialog`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("ask")
        world.closeActivity()

        assertEquals(emptyList(), world.questions)
        assertEquals(ROOT, world.sheets.single().parent)
        world.press(assertNotNull(world.labelled("Yes")).id)
        assertEquals(listOf("yes", "the question is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question for a text has its field over a chat too`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("ask for a name")
        assertEquals(emptyList(), world.questions)
        val sheet = world.sheets.single()
        assertEquals(ROOT, sheet.parent)

        val field = world.java.tree(sheet.id).single { it.kind == "input" }
        world.event(field.id, "changeText", WireValue.Obj(listOf(world.table.key("text") to WireValue.Str("Dusk"))))
        world.press(assertNotNull(world.labelled("Save")).id)
        world.settle()
        assertEquals(listOf("the name is Dusk"), world.app.toasts)
        assertEquals(emptyList(), world.sheets)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a plugin can ask for a text while it starts`() = FakeApp.onEngineThread {
        val asks = listOf(commands(first = """commands["ask for a name"]();"""))
        // Over a chat that is on the screen already, and before Phoenix has one
        for (before in listOf<(World.() -> Unit)?>({ chat() }, null)) {
            val world = World(ownPlugins = asks, before = before)
            world.settle()
            assertEquals(emptyList(), world.questions)
            val sheet = world.sheets.single()
            assertEquals(ROOT, sheet.parent)
            assertEquals(1, world.java.tree(sheet.id).count { it.kind == "input" })

            world.press(assertNotNull(world.labelled("Leave")).id)
            world.settle()
            assertEquals(listOf("the name is undefined"), world.app.toasts)
            assertEquals(emptyList(), world.errors)
        }
    }

    @Test
    fun `a question with a link is a sheet`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("ask with a link")
        assertEquals(emptyList(), world.questions)
        assertEquals(listOf("Join?", "Read the rules first", "Yes"), world.textsIn(world.sheets.single()))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question with more than buttons below it is a sheet`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("ask with a choice")
        assertEquals(emptyList(), world.questions)
        val sheet = world.sheets.single()
        assertEquals(listOf("Delete the chat?", "Yes"), world.textsIn(sheet))
        assertEquals(1, world.java.tree(sheet.id).count { it.kind == "input" })
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a sheet stays open when Phoenix starts its views anew`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("sheet")
        assertEquals(listOf("the sheet"), world.textsIn(world.sheets.single()))

        world.core { root(0) }
        assertEquals(emptyList(), world.sheets)
        world.core {
            create(ROOT)
            root(ROOT)
        }
        world.mainScreen()
        world.chat()
        assertEquals(listOf("the sheet"), world.textsIn(world.sheets.single()))
        assertEquals(emptyList(), world.app.toasts)

        world.tell("ask")
        world.answerDialog("Yes")
        assertEquals("sheet", world.back())
        world.settle()
        assertEquals(listOf("yes", "the question is gone", "the sheet is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question for a text is a dialog when Phoenix has no place for a sheet`() = FakeApp.onEngineThread {
        val world = chat()
        world.screens.failed(IllegalStateException("for the test"))
        world.settle()
        world.tell("ask for a name")

        assertEquals(listOf("Your name?"), world.questions)
        world.answerDialog("Leave")
        assertEquals(listOf("the name is undefined"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a button that closes its page works once`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("open page")
        world.tell("ask to delete")
        world.press(assertNotNull(world.labelled("Delete")).id)
        world.settle(1000)
        assertEquals(Shows.NOTHING, world.pages.shows)
        assertEquals(emptyList(), world.questions)
        assertEquals(emptyList(), world.sheets)

        // The button of another page isn't in the way of the back button
        world.tell("open page")
        assertEquals("page", world.back())
        world.settle(10_000)
        assertEquals(listOf("deleting", "deleted", "the question is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a question that its plugin takes back leaves the screen`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("ask")
        world.tell("take back")

        assertEquals(emptyList(), world.questions)
        assertEquals(listOf("the question is gone"), world.app.toasts)
        // The next one is not the one that left
        world.tell("ask, ask")
        assertEquals(listOf("Restart now?"), world.questions)
        world.answerDialog("Yes")
        assertEquals(listOf("the question is gone", "the question is gone", "yes", "the question is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `the first sheet over a chat can take the focus at once`() = FakeApp.onEngineThread {
        val world = chat()
        world.tell("sheet with a field")

        val field = world.java.tree(world.sheets.single().id).single { it.kind == "input" }
        assertEquals(field.id, world.java.focused)
        assertEquals(emptyList(), world.errors)
    }

    private companion object {
        /** Does what the messages say, each as a list of commands for the same turn. [first] runs at its start. */
        fun commands(first: String = "") = plugin(
            "test.commands",
            """
            var h = React.createElement;
            var Native = duskcord.react.ReactNative;
            var actions = duskcord.discord.actions;
            var finders = duskcord.modules.finders;
            function modals() { return finders.lookupModule(finders.filters.withProps("pushLazy", "popWithKey"))[0]; }
            function text(words) { return h(Native.Text, null, words); }
            function sheet(key, content) {
                actions.ActionSheetActionCreators.openLazy(Promise.resolve({ default: function () {
                    return h(duskcord.discord.design.Design.ActionSheet, { onDismiss: function () { toast("the sheet is gone"); } }, h(content));
                } }), key);
            }
            function Field() {
                var field = React.useRef(null);
                React.useEffect(function () { field.current.focus(); }, []);
                return h(Native.TextInput, { ref: field });
            }
            var commands = {
                "open page": function () {
                    modals().pushLazy(Promise.resolve({ default: function () { return text("the page"); } }), {}, "page");
                },
                "close page": function () { modals().popWithKey("page"); },
                "sheet": function () { sheet("sheet", function () { return text("the sheet"); }); },
                "sheet with a field": function () { sheet("field", Field); },
                "ask": function () {
                    var Design = duskcord.discord.design.Design;
                    actions.AlertActionCreators.openAlert("question", h(Design.AlertModal, {
                        title: "Restart now?",
                        actions: h(Design.AlertActionButton, { text: "Yes", onPress: function () { toast("yes"); } }),
                    }), function () { toast("the question is gone"); });
                },
                "take back": function () { actions.AlertActionCreators.dismissAlert("question"); },
                "ask with a choice": function () {
                    var Design = duskcord.discord.design.Design;
                    actions.AlertActionCreators.openAlert("choice", h(Design.AlertModal, {
                        title: "Delete the chat?",
                        actions: [
                            h(Native.TextInput, { key: "why" }),
                            h(Design.AlertActionButton, { key: "yes", text: "Yes" }),
                        ],
                    }));
                },
                "ask with a link": function () {
                    var Design = duskcord.discord.design.Design;
                    var link = h(Native.Text, { onPress: function () { toast("the rules"); } }, "the rules");
                    actions.AlertActionCreators.openAlert("rules", h(Design.AlertModal, {
                        title: "Join?",
                        content: h(Design.Text, null, "Read ", link, " first"),
                        actions: h(Design.AlertActionButton, { text: "Yes" }),
                    }));
                },
                "ask for a name": function () {
                    api.ui.prompt({ title: "Your name?", confirmText: "Save", cancelText: "Leave" })
                        .then(function (name) { toast("the name is " + name); });
                },
                "ask to delete": function () {
                    var Design = duskcord.discord.design.Design;
                    actions.AlertActionCreators.openAlert("delete", h(Design.AlertModal, {
                        title: "Delete it?",
                        actions: h(Design.AlertActionButton, { text: "Delete", onPress: function () {
                            toast("deleting");
                            modals().popWithKey("page");
                            return new Promise(function (resolve) {
                                setTimeout(function () { toast("deleted"); resolve(); }, 5000);
                            });
                        } }),
                    }), function () { toast("the question is gone"); });
                },
            };
            api.cleanup(duskcord.discord.flux.onFluxEventDispatched("MESSAGE_CREATE", function (event) {
                event.message.content.split(", ").forEach(function (command) { commands[command](); });
                return event;
            }));
            """ + first,
        )
    }
}
