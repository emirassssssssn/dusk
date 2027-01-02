package app.duskcord.xposed.phoenix.discord

import java.lang.reflect.Field
import java.lang.reflect.Modifier
import java.util.concurrent.ConcurrentHashMap

/**
 * Reads the whole numbers that an event of Phoenix's Java side holds. For the reply of a request they are the number
 * of the request and the status, see [MessageReplies].
 *
 * Discord's code has no names that stay, so the fields are found by their kind. Only fields that hold a plain whole
 * number are read. The texts, the lists and the maps of an event, where the headers of a reply are, stay unread.
 */
internal class EventNumbers {
    private val fields = ConcurrentHashMap<Class<*>, Array<Field>>()

    /** The whole numbers of [event], or null if they can't be read. Their order says nothing. */
    fun of(event: Any): IntArray? = try {
        val found = fields.getOrPut(event.javaClass) {
            event.javaClass.declaredFields
                .filter { !Modifier.isStatic(it.modifiers) && it.type == Int::class.javaPrimitiveType }
                .onEach { it.isAccessible = true }
                .toTypedArray()
        }
        IntArray(found.size) { found[it].getInt(event) }
    } catch (e: Exception) {
        null
    }
}
