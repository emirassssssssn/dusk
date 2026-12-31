package app.duskcord.xposed.phoenix

/** Tells whether this process runs Discord's Phoenix client. See `docs/phoenix.md`. */
object Phoenix {
    /** Set once by `phoenixSupport`. Null in a Discord without Phoenix. */
    @Volatile
    internal var startup: PhoenixStartup<*, *>? = null

    /**
     * True once Duskcord saw that Phoenix starts, and then until the process ends. Parts made for the other client check
     * it before they change anything. Discord starts Phoenix after the app has its context, so a part that starts with
     * the context has to check it again later.
     */
    val active: Boolean get() = startup?.active == true

    /** Duskcord's lines about Phoenix, for a log file. They wait from the start of the process. */
    internal val log = PhoenixLog()

    /** Duskcord's link to Phoenix's screens, once it is hooked. A new theme goes to its painter. */
    @Volatile
    internal var bridge: PhoenixBridge? = null
}
