package app.duskcord.xposed.link

import java.nio.ByteBuffer
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.io.encoding.Base64

/**
 * The phone's side of the computer link's protocol. `bundle/scripts/link/protocol.ts` holds the computer's side,
 * and both must stay in step: `LinkCryptoTest` checks the same values as `protocol.test.ts`.
 *
 * The code that the computer shows never goes over the network. Both sides stretch it with PBKDF2, mix in random
 * bytes from each side, and prove that they know it. Each message after that is sealed with AES-256-GCM under a key
 * of its own for each direction, numbered, so that none can be read, changed, dropped, repeated or swapped.
 */
internal object LinkCrypto {
    const val PROTOCOL = 1
    const val CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    const val CODE_LENGTH = 12
    const val KEY_ITERATIONS = 65_536
    const val NONCE_BYTES = 16
    const val SALT_BYTES = 16
    const val PROOF_BYTES = 32

    private val LABEL = "duskcord-link-1".toByteArray()

    /**
     * A code as typed, in the form both sides use: capitals, without dashes and spaces, with O as 0 and I or L as 1.
     * Returns `null` for a text that is no code.
     */
    fun normalizeCode(text: String): String? {
        val code = text.uppercase()
            .filterNot { it.isWhitespace() || it == '-' }
            .replace('O', '0')
            .replace('I', '1')
            .replace('L', '1')
        return code.takeIf { it.length == CODE_LENGTH && it.all { letter -> letter in CODE_ALPHABET } }
    }

    fun hmac(key: ByteArray, data: ByteArray): ByteArray =
        Mac.getInstance("HmacSHA256").run {
            init(SecretKeySpec(key, "HmacSHA256"))
            doFinal(data)
        }

    /** PBKDF2 with HMAC-SHA256, for one block of 32 bytes. Written out, as Android 7 has no PBKDF2WithHmacSHA256. */
    fun pbkdf2(password: ByteArray, salt: ByteArray, iterations: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(password, "HmacSHA256")) }
        var block = mac.doFinal(salt + byteArrayOf(0, 0, 0, 1))
        val result = block.copyOf()
        repeat(iterations - 1) {
            block = mac.doFinal(block)
            for (index in result.indices) result[index] = (result[index].toInt() xor block[index].toInt()).toByte()
        }
        return result
    }

    fun deriveKeys(
        code: String,
        salt: ByteArray,
        phoneNonce: ByteArray,
        computerNonce: ByteArray,
        iterations: Int = KEY_ITERATIONS,
    ): LinkKeys {
        val master = pbkdf2(code.toByteArray(), salt, iterations)
        val key = hmac(master, LABEL + phoneNonce + computerNonce)
        return LinkKeys(
            computerProof = hmac(key, "computer proof".toByteArray()),
            phoneProof = hmac(key, "phone proof".toByteArray()),
            toPhone = hmac(key, "computer to phone".toByteArray()),
            toComputer = hmac(key, "phone to computer".toByteArray()),
        )
    }

    /** Compares two secrets in the same time, whatever they hold. */
    fun sameBytes(a: ByteArray, b: ByteArray) = MessageDigest.isEqual(a, b)

    fun encode(bytes: ByteArray) = Base64.Default.encode(bytes)

    /** Bytes from base 64, or `null` unless there are exactly [length] of them. */
    fun decode(text: String?, length: Int): ByteArray? {
        if (text == null) return null
        val bytes = runCatching { Base64.Default.decode(text) }.getOrNull() ?: return null
        return bytes.takeIf { it.size == length }
    }

    /** Nonce of a frame: four zero bytes, then its number as eight bytes, big end first. */
    fun frameNonce(counter: Long): ByteArray = ByteBuffer.allocate(12).putInt(0).putLong(counter).array()
}

internal class LinkKeys(
    /** What the computer shows, to prove that it knows the code. */
    val computerProof: ByteArray,
    /** What the phone shows, to prove that it knows the code. */
    val phoneProof: ByteArray,
    /** Seals the messages from the computer to the phone. */
    val toPhone: ByteArray,
    /** Seals the messages from the phone to the computer. */
    val toComputer: ByteArray,
)

/** Seals the messages of one direction, numbered from 0. */
internal class FrameSealer(key: ByteArray) {
    private val key = SecretKeySpec(key, "AES")
    private var counter = 0L

    @Synchronized
    fun seal(text: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, LinkCrypto.frameNonce(counter++)))
        return LinkCrypto.encode(cipher.doFinal(text.toByteArray()))
    }
}

/** Opens the messages of one direction, in order. Throws for a frame that was changed or is out of order. */
internal class FrameOpener(key: ByteArray) {
    private val key = SecretKeySpec(key, "AES")
    private var counter = 0L

    @Synchronized
    fun open(line: String): String {
        val sealed = Base64.Default.decode(line)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, LinkCrypto.frameNonce(counter)))
        val text = cipher.doFinal(sealed).toString(Charsets.UTF_8)
        counter++
        return text
    }
}
