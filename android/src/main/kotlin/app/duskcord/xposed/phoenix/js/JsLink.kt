package app.duskcord.xposed.phoenix.js

/**
 * What Duskcord's screen in Phoenix tells the JS engine. Every call returns right away, as the callers run on Phoenix's
 * own threads. JS does the work on its thread and answers with new views.
 */
internal interface JsLink {
    /**
     * Whether JS can't draw: its start failed, or one of its scripts had to be stopped. Duskcord's pages that are
     * written in Kotlin show in its place then.
     */
    val failed: Boolean

    /** Something the user did with a view that JS drew, such as a press. [payload] is JSON, or null without one. */
    fun event(view: Int, name: String, payload: String?)

    /**
     * The user went back from the pages of these surfaces, the one on top first. JS closes them, up to one that keeps
     * the press for itself, such as a page with an open sheet.
     */
    fun back(surfaces: List<Int>)

    /** Phoenix can't show the pages of these surfaces, or stopped showing them. JS has to close them. */
    fun gone(surfaces: List<Int>)

    /** Views that JS drew came into Phoenix's settings or onto a page, or the last of them left. Grafts don't count. */
    fun showing(on: Boolean) = Unit

    /** Phoenix changed between its dark and its light theme. */
    fun theme(light: Boolean)

    /** Phoenix shows this one of Discord's themes, by Discord's own name of it, such as `darker`. */
    fun base(name: String) = Unit

    /**
     * The app can't show what JS drew, for [reason]. JS stops drawing, see [failed].
     */
    fun broke(reason: String)

    /**
     * What changed of the views of Phoenix's own screens, for the scripts that change them: a list of items, see
     * `PhoenixScreens` and `bundle/phoenix/screens/views.ts`.
     */
    fun views(items: List<Any?>) = Unit
}
