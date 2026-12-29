package app.duskcord.launcher.ui

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.util.AttributeSet
import android.view.View
import app.duskcord.launcher.R
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.sin

/**
 * Duskcord's mark, which also shows how far an installation is. The speech bubble is cut into three bands around
 * the sun, and the sun is the fourth part. Each part fills up on its own, away from the tip of the bubble's tail.
 * The shapes are those of assets/icon.png.
 */
internal class MarkView(context: Context, attributes: AttributeSet?) : View(context, attributes) {
    private val bubbleColor = context.getColor(R.color.mark_bubble)
    private val colors = intArrayOf(bubbleColor, bubbleColor, bubbleColor, context.getColor(R.color.mark_sun))
    private val empty = context.getColor(R.color.graphite)
    private val waiting = context.getColor(R.color.text_faint)
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    /** Goes a little over the edges, so the background doesn't shine through between two bands. */
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL_AND_STROKE
        strokeWidth = 1f
    }

    /** The whole bubble, which is drawn first. Its bands would show thin lines between them. */
    private val bubble = Path()
    private val parts = List(PARTS) { Path() }
    private val front = Path()
    private val filled = Path()
    private var scale = 1f

    /** What is on the screen, on its way to [targets]. */
    private val fills = FloatArray(PARTS)
    private var targets: List<Float?> = List(PARTS) { 0f }
    private var filling: ValueAnimator? = null

    /** For parts whose progress isn't known. */
    private var breathing: ValueAnimator? = null

    /** As in [ProgressLine]. */
    private var isSeen = false

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    /** Shows how full each part is, from 0 to 1. Null is for one that is in progress, without a number. */
    fun show(parts: List<Float?>, animate: Boolean = true) {
        if (parts == targets) return
        targets = parts
        filling?.cancel()
        val from = fills.copyOf()
        val to = FloatArray(PARTS) { parts[it] ?: 0f }
        if (animate && Motion.isOn && isSeen && isLaidOut) {
            filling = ValueAnimator.ofFloat(0f, 1f).setDuration(Motion.PROGRESS).apply {
                interpolator = Motion.standard
                addUpdateListener {
                    val step = it.animatedValue as Float
                    for (index in fills.indices) fills[index] = from[index] + (to[index] - from[index]) * step
                    invalidate()
                }
                start()
            }
        } else {
            to.copyInto(fills)
            invalidate()
        }
        breathe()
    }

    private fun breathe() {
        val isNeeded = null in targets && isSeen && Motion.isOn
        if (!isNeeded) {
            breathing?.cancel()
            breathing = null
        } else if (breathing == null) {
            breathing = ValueAnimator.ofFloat(0f, 1f).setDuration(Motion.ROUND).apply {
                interpolator = null
                repeatCount = ValueAnimator.INFINITE
                addUpdateListener { invalidate() }
                start()
            }
        }
    }

    override fun onVisibilityAggregated(isVisible: Boolean) {
        super.onVisibilityAggregated(isVisible)
        isSeen = isVisible
        if (!isVisible) filling?.end()
        breathe()
    }

    override fun onMeasure(widthSpec: Int, heightSpec: Int) {
        val height = getDefaultSize(0, heightSpec)
        setMeasuredDimension(resolveSize((height * WIDTH / HEIGHT).toInt(), widthSpec), height)
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        scale = min(width / WIDTH, height / HEIGHT)
        bubble.rewind()
        for ((index, arc) in OUTLINE.withIndex()) {
            val x = arc[0] * scale
            val y = arc[1] * scale
            val radius = arc[2] * scale
            bubble.arcTo(x - radius, y - radius, x + radius, y + radius, arc[3], arc[4], index == 0)
        }
        bubble.close()

        val sunX = SUN_X * scale
        val sunY = SUN_Y * scale
        val near = Path().apply { addCircle(sunX, sunY, BANDS[0] * scale, Path.Direction.CW) }
        val far = Path().apply { addCircle(sunX, sunY, BANDS[1] * scale, Path.Direction.CW) }
        val middle = Path().apply { op(bubble, far, Path.Op.INTERSECT) }
        parts[0].op(bubble, far, Path.Op.DIFFERENCE)
        parts[1].op(middle, near, Path.Op.DIFFERENCE)
        parts[2].op(bubble, near, Path.Op.INTERSECT)
        parts[3].rewind()
        parts[3].addCircle(sunX, sunY, SUN * scale, Path.Direction.CW)
    }

    override fun onDraw(canvas: Canvas) {
        paint.color = empty
        canvas.drawPath(bubble, paint)
        canvas.drawPath(parts[SUN_PART], paint)

        for ((index, part) in parts.withIndex()) {
            if (targets[index] == null) {
                fillPaint.color = breath()
                canvas.drawPath(part, fillPaint)
            }
            val fill = fills[index]
            if (fill <= 0f) continue
            fillPaint.color = colors[index]
            if (fill >= 1f) {
                canvas.drawPath(part, fillPaint)
                continue
            }
            val (from, to) = REACH[index]
            front.rewind()
            front.addCircle(TIP_X * scale, TIP_Y * scale, (from + (to - from) * fill) * scale, Path.Direction.CW)
            if (filled.op(part, front, Path.Op.INTERSECT)) canvas.drawPath(filled, fillPaint)
        }
    }

    /** Between the color of an empty part and a slightly lighter one. */
    private fun breath(): Int {
        val time = breathing?.animatedValue as? Float ?: 0.5f
        val share = abs(sin(time * Math.PI)).toFloat() * 0.55f
        fun mix(from: Int, to: Int) = (from + (to - from) * share).toInt()
        return Color.rgb(
            mix(Color.red(empty), Color.red(waiting)),
            mix(Color.green(empty), Color.green(waiting)),
            mix(Color.blue(empty), Color.blue(waiting)),
        )
    }

    companion object {
        /** The whole mark, for an installed Duskcord. */
        val FULL = listOf<Float?>(1f, 1f, 1f, 1f)
        val EMPTY = listOf<Float?>(0f, 0f, 0f, 0f)

        /**
         * The bubble's outline as arcs, clockwise from the lower tip of the crescent: the center, the radius,
         * the angle that the arc starts at, and how far it turns. A negative turn goes the other way.
         */
        private val OUTLINE = listOf(
            floatArrayOf(150.09f, 156f, 150.09f, 17.35f, 99.61f),
            floatArrayOf(9.99f, 179.44f, 131.79f, 56.85f, 31.59f),
            floatArrayOf(13.25f, 298.99f, 12.2f, 88.44f, 135.04f),
            floatArrayOf(-54.32f, 234.92f, 80.91f, 43.48f, -39.19f),
            floatArrayOf(150.09f, 156f, 150.09f, 145.52f, 111.99f),
            floatArrayOf(120.01f, 20.2f, 11f, -102.49f, 134.25f),
            floatArrayOf(226.29f, 86f, 114f, -148.24f, -148.67f),
            floatArrayOf(282.85f, 197.47f, 11f, -116.9f, 134.25f),
        )
        private const val PARTS = 4
        private const val SUN_PART = 3
        private const val WIDTH = 312.29f
        private const val HEIGHT = 311.19f
        private const val SUN_X = 226.29f
        private const val SUN_Y = 86f
        private const val SUN = 86f

        /** Where the bands of the bubble end, measured from the sun's center. Each band has a third of the area. */
        private val BANDS = floatArrayOf(157f, 200f)

        /** The tip of the tail, which every part fills up from. */
        private const val TIP_X = 4.81f
        private const val TIP_Y = 307.8f

        /** How far the nearest and the farthest point of each part are from that tip. */
        private val REACH = listOf(-0.9f to 239.8f, 112.5f to 297.7f, 155.4f to 322f, 226.4f to 400.5f)
    }
}
