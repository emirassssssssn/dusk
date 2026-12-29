package app.duskcord.xposed.tweaks

import app.duskcord.bridge.asDelegate
import app.duskcord.core.toNativeMap
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.link.LinkController
import app.duskcord.xposed.tweak
import app.duskcord.xposed.tweaks.bridge.DuskcordBridgeRegistry

/** The device event that tells JS to read the link. */
private const val CHANGED = "duskcord.link.changed"

/**
 * `duskcord.link.*` bridge methods, for Settings > Duskcord > Computer link.
 *
 * The phone connects to `deno run link` on a computer of its own network, only after the user typed the address and
 * the code that the computer shows. Nothing links by itself, and a link ends when the app's JS starts again.
 */
val linkSupport by tweak {
    val link = LinkController(
        currentInstance = { DuskcordBridgeRegistry.currentReactInstance },
        notify = { instance ->
            // An event and not a call: JS reads with `take` when it gets to it
            DuskcordBridgeRegistry.emitDeviceEvent(instance, CHANGED)
        },
    )

    /** `duskcord.link.connect(address, code) -> string | null`, what is wrong with them, or `null` when it starts. */
    registerNativeMethod("duskcord.link.connect") { args ->
        val argv = args.asDelegate()
        val address by argv.string()
        val code by argv.string()
        link.connect(address, code)
    }

    /** `duskcord.link.relink() -> boolean`, with the last address and code of this run of the app. */
    registerNativeMethod("duskcord.link.relink") { link.relink() }

    /** `duskcord.link.take() -> snapshot`, the state and the messages that came since the last call. */
    registerNativeMethod("duskcord.link.take") { link.take().toNativeMap() }

    /** `duskcord.link.send(texts) -> boolean`, `false` when they can't go. */
    registerNativeMethod("duskcord.link.send") { args ->
        val argv = args.asDelegate()
        val texts by argv.arrayList()
        link.send(texts)
    }

    registerNativeMethod("duskcord.link.close") {
        link.close()
        true
    }
}
