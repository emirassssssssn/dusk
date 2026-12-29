package app.duskcord.xposed.voice

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class LeaveOnCloseGateTest {
    private var time = 10_000L
    private val gate = LeaveOnCloseGate { time }
    private val js = Any()

    @Test
    fun `stays quiet until JS turns it on`() {
        assertFalse(gate.isOn)
        assertFalse(gate.shouldTell(js))
    }

    @Test
    fun `tells the JS that turned it on`() {
        gate.set(true, js)

        assertTrue(gate.isOn)
        assertTrue(gate.shouldTell(js))
    }

    @Test
    fun `does not tell another JS`() {
        gate.set(true, js)

        assertFalse(gate.shouldTell(Any()))
        assertFalse(gate.shouldTell(null))
    }

    @Test
    fun `stays off without a JS to tell`() {
        gate.set(true, null)

        assertFalse(gate.isOn)
        assertFalse(gate.shouldTell(null))
    }

    @Test
    fun `stops telling after JS turns it off`() {
        gate.set(true, js)
        gate.set(false, js)

        assertFalse(gate.isOn)
        assertFalse(gate.shouldTell(js))
    }

    @Test
    fun `tells once for the services of one swipe`() {
        gate.set(true, js)

        assertTrue(gate.shouldTell(js))
        assertFalse(gate.shouldTell(js))

        time += LeaveOnCloseGate.WINDOW_MS - 1
        assertFalse(gate.shouldTell(js))
    }

    @Test
    fun `tells again for a later swipe`() {
        gate.set(true, js)
        assertTrue(gate.shouldTell(js))

        time += LeaveOnCloseGate.WINDOW_MS
        assertTrue(gate.shouldTell(js))
    }

    @Test
    fun `tells again after the clock went back`() {
        gate.set(true, js)
        assertTrue(gate.shouldTell(js))

        time -= 60_000
        assertTrue(gate.shouldTell(js))
    }

    @Test
    fun `a new JS takes over`() {
        val next = Any()
        gate.set(true, js)
        gate.set(true, next)

        assertFalse(gate.shouldTell(js))
        assertTrue(gate.shouldTell(next))
    }
}
