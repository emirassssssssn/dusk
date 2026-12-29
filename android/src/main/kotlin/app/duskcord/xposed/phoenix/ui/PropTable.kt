package app.duskcord.xposed.phoenix.ui

/**
 * Phoenix's table of prop and event names. A name's place in the table is its key on the wire.
 *
 * Discord only adds names at the end of the table, so the keys of older names stay the same. Duskcord still reads the
 * table from the app that runs, see `PhoenixBridge`.
 */
internal class PropTable(names: List<String>) {
    private val names = names.toList()
    private val keys = HashMap<String, Int>(names.size * 2).apply {
        // The first place counts if a name comes twice.
        names.forEachIndexed { index, name -> putIfAbsent(name, index) }
    }

    val size get() = names.size

    fun keyOrNull(name: String): Int? = keys[name]

    fun key(name: String): Int = keys[name] ?: throw NoSuchElementException("Phoenix has no prop $name")

    fun name(key: Int): String? = names.getOrNull(key)

    /** Whether the table has every name in [required]. */
    fun hasAll(required: Collection<String>) = required.all(keys::containsKey)

    fun missing(required: Collection<String>) = required.filterNot(keys::containsKey)
}
