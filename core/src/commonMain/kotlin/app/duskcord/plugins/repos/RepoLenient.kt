package app.duskcord.plugins.repos

import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.nullable
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Serializers for fields that came after the first index format. A value of the wrong type is left out and the rest
// of the index still reads, so one odd field can't take a whole repository away.

private fun JsonPrimitive.textOrNull() = takeIf { it.isString }?.content

/** A list of texts. Anything else is an empty list, and entries that aren't texts are left out. */
internal object LenientTextListSerializer : KSerializer<List<String>> {
    private val delegate = ListSerializer(String.serializer())
    override val descriptor: SerialDescriptor = delegate.descriptor

    override fun deserialize(decoder: Decoder): List<String> {
        val json = decoder as? JsonDecoder ?: return delegate.deserialize(decoder)
        val array = json.decodeJsonElement() as? JsonArray ?: return emptyList()
        return array.mapNotNull { (it as? JsonPrimitive)?.textOrNull() }
    }

    override fun serialize(encoder: Encoder, value: List<String>) = delegate.serialize(encoder, value)
}

/** A text, or `null` for anything else. */
internal object LenientTextSerializer : KSerializer<String?> {
    private val delegate = String.serializer().nullable
    override val descriptor: SerialDescriptor = delegate.descriptor

    override fun deserialize(decoder: Decoder): String? {
        val json = decoder as? JsonDecoder ?: return delegate.deserialize(decoder)
        return (json.decodeJsonElement() as? JsonPrimitive)?.textOrNull()
    }

    override fun serialize(encoder: Encoder, value: String?) = delegate.serialize(encoder, value)
}

/** An object of objects. Anything else is an empty map, and entries that aren't objects are left out. */
internal object LenientObjectMapSerializer : KSerializer<Map<String, JsonObject>> {
    private val delegate = MapSerializer(String.serializer(), JsonObject.serializer())
    override val descriptor: SerialDescriptor = delegate.descriptor

    override fun deserialize(decoder: Decoder): Map<String, JsonObject> {
        val json = decoder as? JsonDecoder ?: return delegate.deserialize(decoder)
        val element = json.decodeJsonElement() as? JsonObject ?: return emptyMap()
        return buildMap { for ((key, value) in element) if (value is JsonObject) put(key, value) }
    }

    override fun serialize(encoder: Encoder, value: Map<String, JsonObject>) = delegate.serialize(encoder, value)
}
