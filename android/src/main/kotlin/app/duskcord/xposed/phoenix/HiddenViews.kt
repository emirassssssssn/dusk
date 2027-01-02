package app.duskcord.xposed.phoenix

import app.duskcord.xposed.phoenix.wire.WireValue
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap

/**
 * The views of Phoenix's own screens that style sheets and scripts hide. Both set the same prop of Phoenix for it. So
 * the one that lets go of a view asks here what the other one wants of it. Safe for threads.
 */
internal class HiddenViews {
    /** What a style makes of the hiding of a view: true hides it, and false shows it even if the core hides it. */
    val byStyles: MutableMap<Int, Boolean> = ConcurrentHashMap()

    /** The views that are hidden for a script, whatever a style says of them. */
    val byScripts: MutableSet<Int> = Collections.newSetFromMap(ConcurrentHashMap())

    /** How see-through a style makes a window. The scripts set the same prop of a window that they hide. */
    val opacities: MutableMap<Int, WireValue> = ConcurrentHashMap()

    /** Phoenix dropped every view. The ones that come can have the same numbers, and nobody hides these yet. */
    fun clear() {
        byStyles.clear()
        byScripts.clear()
        opacities.clear()
    }

    companion object {
        /**
         * The kinds of view that Phoenix shows as a window over its screen. Nobody sees a hidden one, but it still
         * takes every touch. So a style never hides one, and a script only for a time.
         */
        val WINDOW_KINDS = setOf("modal", "sheet", "popover")
    }
}
