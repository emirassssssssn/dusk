package app.duskcord.xposed.phoenix.discord

import java.lang.ref.WeakReference
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method
import java.lang.reflect.Modifier

/**
 * The queue through which Phoenix's Java side hands an event to its core, as far as Duskcord holds back messages of
 * Discord's gateway there.
 *
 * It is a static method: `(GuestHost, event, byte[], Function0, Function0, ?, int)`, with Kotlin's mask of default
 * arguments last. After the core took the event, the second function runs at once and the first one on the main
 * thread. A message of the gateway comes with the second one, which counts its bytes as taken. Phoenix closes the
 * connection when too many bytes wait, so that function also has to run for a message that the core never gets.
 *
 * [original] calls the method without Duskcord's hook, and [onMain] runs something on the main thread.
 */
internal class EventQueue private constructor(
    private val call: Method,
    private val original: (args: Array<Any?>) -> Unit,
    private val onMain: (() -> Unit) -> Unit,
) {
    /** The message of the gateway that the hook got with [args], which stays as it is. */
    fun delivery(args: Array<Any?>): Delivery = Stopped(args)

    private inner class Stopped(args: Array<Any?>) : Delivery {
        // The last message stays here until the next one comes, so it holds neither the core nor the body
        private val guest = WeakReference(args[GUEST])
        private val rest = args.copyOf().also {
            it[GUEST] = null
            it[BODY] = null
        }

        override fun pass(body: ByteArray) = send(body, rest.copyOf())

        override fun drop() {
            run(rest[AFTER])
            rest[LATER]?.let { onMain { run(it) } }
        }

        override fun add(body: ByteArray) {
            val args = rest.copyOf()
            // Nobody counted the bytes of this one, so nothing may count them as taken
            args[LATER] = null
            args[AFTER] = null
            args[OTHER] = null
            args[MASK] = (args[MASK] as Int) or NO_CALLBACKS
            send(body, args)
        }

        private fun send(body: ByteArray, args: Array<Any?>) {
            args[GUEST] = guest.get() ?: return
            args[BODY] = body
            original(args)
        }

        private fun run(callback: Any?) {
            if (callback == null) return
            try {
                call.invoke(callback)
            } catch (e: InvocationTargetException) {
                throw e.cause ?: e
            }
        }
    }

    companion object {
        private const val GUEST = 0
        private const val BODY = 2
        private const val LATER = 3
        private const val AFTER = 4
        private const val OTHER = 5
        private const val MASK = 6

        /** Kotlin's mask for the two functions and the argument after them, which then take their defaults: none. */
        private const val NO_CALLBACKS = (1 shl (LATER - 1)) or (1 shl (AFTER - 1)) or (1 shl (OTHER - 1))

        /**
         * The queue of the method that [PhoenixMessages]'s hook found, or null if its two functions have another shape,
         * so that Duskcord can't tell Phoenix that a message was taken.
         */
        fun of(method: Method, original: (args: Array<Any?>) -> Unit, onMain: (() -> Unit) -> Unit): EventQueue? {
            val params = method.parameterTypes
            if (params.size != MASK + 1 || params[LATER] != params[AFTER] || !params[AFTER].isInterface) return null
            val call = params[AFTER].methods.singleOrNull { Modifier.isAbstract(it.modifiers) && it.parameterTypes.isEmpty() } ?: return null
            if (params[AFTER].methods.count { Modifier.isAbstract(it.modifiers) } != 1) return null
            return EventQueue(call, original, onMain)
        }
    }
}
