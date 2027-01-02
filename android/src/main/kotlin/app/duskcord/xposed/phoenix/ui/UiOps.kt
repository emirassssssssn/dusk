// The format of this file comes from Sunbird's crate phoenix_ui_mobile (https://github.com/sunbird-tools/sunbird),
// Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2. Duskcord distributes it under the GPL-3.0,
// as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.ui

import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireReader
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter

/** A prop of a view: a key of Phoenix's prop table and its value. */
internal data class Prop(val key: Int, val value: WireValue)

/** One step over the cached children of a view: keep [keep], skip [del], then add [ins]. */
internal class ChildEdit(val keep: Int, val del: Int, val ins: IntArray)

/**
 * One thing that the phone's back button can close, as Phoenix's core lists it: an open window or a navigator by its
 * view, or something that the core closes itself, with the view 0. [flags] say what closes it.
 */
internal class BackEntry(val id: Int, val view: Int, val flags: Int, val name: String) {
    companion object {
        /** The back button and the back gesture. */
        const val BACK = 1

        /** The escape key of a keyboard. */
        const val ESCAPE = 2
    }
}

/**
 * An op of a UI batch, which Phoenix's core sends its Java side through `GuestHost.applyOps`. See `docs/phoenix.md`.
 */
internal sealed interface UiOp {
    class Create(val id: Int, val kind: String, val props: List<Prop>) : UiOp

    class Update(val id: Int, val props: List<Prop>) : UiOp

    class Children(val id: Int, val ids: IntArray) : UiOp

    class Delete(val ids: IntArray) : UiOp

    class ChildEdits(val id: Int, val edits: List<ChildEdit>) : UiOp

    /** Gives the focus to the view [id], such as a text field. Without one, no view has it anymore. */
    class Focus(val id: Int?) : UiOp

    /** Scrolls a list, or a row that scrolls sideways. [target] says where to, by one of the views in it. */
    class Scroll(val id: Int, val target: WireValue) : UiOp

    /** What the phone's back button can close, the one on top first. It replaces the list before it. */
    class BackEntries(val version: Int, val entries: List<BackEntry>) : UiOp

    /** An op that Duskcord only passes on, such as motion. Its bytes stay as they came. */
    class Other(val code: Int) : UiOp
}

/** An op of a batch, and where its bytes are in the batch. */
internal class BatchOp(val op: UiOp, val start: Int, val end: Int)

internal object UiOps {
    const val VERSION = 1

    /** Reads the ops of a batch of [length] bytes. Throws [WireException] if the bytes are not a batch Duskcord knows. */
    fun decode(bytes: ByteArray, length: Int = bytes.size): List<BatchOp> {
        val reader = WireReader(bytes, 0, length)
        val version = reader.u8()
        if (version != VERSION) throw WireException("UI batch version $version")

        val ops = ArrayList<BatchOp>()
        while (!reader.atEnd) {
            val start = reader.pos
            val op = when (val code = reader.u8()) {
                1 -> {
                    val id = reader.i32()
                    val kind = reader.text(reader.u16())
                    UiOp.Create(id, kind, props(reader))
                }

                2 -> UiOp.Update(reader.i32(), props(reader))
                3 -> UiOp.Children(reader.i32(), reader.ints())
                4 -> UiOp.Delete(reader.ints())
                5 -> {
                    reader.i32()
                    UiOp.Other(code)
                }

                6 -> UiOp.Focus(if (reader.u8() != 0) reader.i32() else null)
                7 -> UiOp.Scroll(reader.i32(), reader.value())

                8 -> UiOp.Other(code)
                9 -> {
                    reader.ints()
                    UiOp.Other(code)
                }

                10 -> {
                    val id = reader.i32()
                    val edits = List(reader.count(12)) { ChildEdit(reader.i32(), reader.i32(), reader.ints()) }
                    UiOp.ChildEdits(id, edits)
                }

                // Each starts with a number. Op 11 ends there.
                11, 12 -> {
                    reader.i32()
                    // A list of ids, as in Children
                    if (code == 12) reader.take(reader.count(4) * 4)
                    UiOp.Other(code)
                }

                13 -> backEntries(reader)
                else -> throw WireException("Unknown op $code at $start")
            }
            ops += BatchOp(op, start, reader.pos)
        }
        return ops
    }

    private fun props(reader: WireReader): List<Prop> = List(reader.u16()) { Prop(reader.u16(), reader.value()) }

    /** Reads the op [UiOp.BackEntries], after its code. */
    fun backEntries(reader: WireReader): UiOp.BackEntries {
        val version = reader.i32()
        val entries = List(reader.count(11)) { BackEntry(reader.i32(), reader.i32(), reader.u8(), reader.text(reader.u16())) }
        return UiOp.BackEntries(version, entries)
    }

    /** A whole batch of Duskcord's own ops. */
    fun encode(ops: List<UiOp>): ByteArray {
        val writer = WireWriter()
        writer.u8(VERSION)
        ops.forEach { write(writer, it) }
        return writer.toByteArray()
    }

    /** Duskcord's own ops without the byte that starts a batch, for behind the ops of another batch. */
    fun encodeMore(ops: List<UiOp>): ByteArray {
        val writer = WireWriter()
        ops.forEach { write(writer, it) }
        return writer.toByteArray()
    }

    /**
     * Writes one of Duskcord's own ops.
     *
     * Its values must not hold word lists, as a word patch of the same batch counts them.
     */
    fun write(writer: WireWriter, op: UiOp) {
        when (op) {
            is UiOp.Create -> {
                writer.u8(1)
                writer.i32(op.id)
                writer.shortText(op.kind)
                props(writer, op.props)
            }

            is UiOp.Update -> {
                writer.u8(2)
                writer.i32(op.id)
                props(writer, op.props)
            }

            is UiOp.Children -> {
                writer.u8(3)
                writer.i32(op.id)
                writer.ints(op.ids)
            }

            is UiOp.Delete -> {
                writer.u8(4)
                writer.ints(op.ids)
            }

            is UiOp.Focus -> {
                writer.u8(6)
                writer.u8(if (op.id != null) 1 else 0)
                op.id?.let(writer::i32)
            }

            is UiOp.Scroll -> {
                if (hasWords(op.target)) throw IllegalArgumentException("Duskcord's ops carry no word lists")
                writer.u8(7)
                writer.i32(op.id)
                writer.value(op.target)
            }

            is UiOp.ChildEdits -> {
                writer.u8(10)
                writer.i32(op.id)
                writer.i32(op.edits.size)
                for (edit in op.edits) {
                    writer.i32(edit.keep)
                    writer.i32(edit.del)
                    writer.ints(edit.ins)
                }
            }

            is UiOp.BackEntries -> {
                writer.u8(13)
                writer.i32(op.version)
                writer.i32(op.entries.size)
                for (entry in op.entries) {
                    writer.i32(entry.id)
                    writer.i32(entry.view)
                    writer.u8(entry.flags)
                    writer.shortText(entry.name)
                }
            }

            is UiOp.Other -> throw IllegalArgumentException("Op ${op.code} can only be passed on")
        }
    }

    private fun props(writer: WireWriter, props: List<Prop>) {
        writer.u16(props.size)
        for (prop in props) {
            if (hasWords(prop.value)) throw IllegalArgumentException("Duskcord's ops carry no word lists")
            writer.u16(prop.key)
            writer.value(prop.value)
        }
    }

    private fun hasWords(value: WireValue): Boolean = when (value) {
        is WireValue.Words, is WireValue.WordPatch -> true
        is WireValue.Arr -> value.items.any(::hasWords)
        is WireValue.Obj -> value.fields.any { hasWords(it.second) }
        is WireValue.Dict -> value.entries.any { hasWords(it.second) }
        else -> false
    }
}

/** A batch made from the ops of another one. An op it keeps keeps its bytes, so Duskcord never changes Phoenix's own ops. */
internal class BatchBuilder(private val source: ByteArray) {
    private val writer = WireWriter(source.size + 256).apply { u8(UiOps.VERSION) }

    fun keep(op: BatchOp) = writer.bytes(source, op.start, op.end)

    fun add(op: UiOp) = UiOps.write(writer, op)

    fun build(): ByteArray = writer.toByteArray()
}
