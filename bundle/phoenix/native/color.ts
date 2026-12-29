/**
 * Colors, from the forms React Native accepts to the number Phoenix takes: alpha, red, green and blue, one byte each.
 */

const Named: Record<string, number> = {
    transparent: 0x00000000,
    black: 0xff000000,
    white: 0xffffffff,
    red: 0xffff0000,
    green: 0xff008000,
    blue: 0xff0000ff,
    yellow: 0xffffff00,
    orange: 0xffffa500,
    purple: 0xff800080,
    pink: 0xffffc0cb,
    gray: 0xff808080,
    grey: 0xff808080,
    cyan: 0xff00ffff,
    magenta: 0xffff00ff,
}

/** A color that depends on the theme. Discord's design tokens give these, and `resolve` picks the value. */
export interface ThemedColor {
    readonly semantic: string
    resolve(): number
}

export function isThemedColor(value: unknown): value is ThemedColor {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as ThemedColor).resolve === 'function' &&
        typeof (value as ThemedColor).semantic === 'string'
    )
}

const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value)))

export const argb = (alpha: number, red: number, green: number, blue: number) =>
    ((byte(alpha) << 24) |
        (byte(red) << 16) |
        (byte(green) << 8) |
        byte(blue)) >>>
    0

function hue(p: number, q: number, t: number) {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
}

function channel(text: string, scale: number) {
    return text.endsWith('%')
        ? (Number.parseFloat(text) / 100) * scale
        : Number.parseFloat(text)
}

/** The color as a number, or nothing when the value is no color. */
export function parseColor(value: unknown): number | undefined {
    if (value == null) return
    if (isThemedColor(value)) return value.resolve()
    // React Native's processed colors are numbers of the same form
    if (typeof value === 'number') return value >>> 0
    if (typeof value !== 'string') return

    const text = value.trim().toLowerCase()

    if (text.startsWith('#')) {
        const hex = text.slice(1)
        if (!/^[0-9a-f]+$/.test(hex)) return

        switch (hex.length) {
            case 3:
            case 4: {
                const [r, g, b, a = 'f'] = hex
                return argb(
                    Number.parseInt(a + a, 16),
                    Number.parseInt(r! + r, 16),
                    Number.parseInt(g! + g, 16),
                    Number.parseInt(b! + b, 16),
                )
            }
            case 6:
                return (0xff000000 | Number.parseInt(hex, 16)) >>> 0
            case 8:
                // Written as red, green, blue, alpha
                return (
                    ((Number.parseInt(hex.slice(6), 16) << 24) |
                        Number.parseInt(hex.slice(0, 6), 16)) >>>
                    0
                )
        }
        return
    }

    const call = text.match(/^(rgba?|hsla?)\(([^)]*)\)$/)
    if (call) {
        const parts = call[2]!.split(/[\s,/]+/).filter(Boolean)
        if (parts.length < 3) return

        const alpha = parts[3] === undefined ? 255 : channel(parts[3], 1) * 255

        if (call[1]!.startsWith('rgb'))
            return argb(
                alpha,
                channel(parts[0]!, 255),
                channel(parts[1]!, 255),
                channel(parts[2]!, 255),
            )

        const h = (((Number.parseFloat(parts[0]!) % 360) + 360) % 360) / 360
        const s = Number.parseFloat(parts[1]!) / 100
        const l = Number.parseFloat(parts[2]!) / 100
        if (s === 0) return argb(alpha, l * 255, l * 255, l * 255)

        const q = l < 0.5 ? l * (1 + s) : l + s - l * s
        const p = 2 * l - q
        return argb(
            alpha,
            hue(p, q, h + 1 / 3) * 255,
            hue(p, q, h) * 255,
            hue(p, q, h - 1 / 3) * 255,
        )
    }

    return Named[text]
}

/** The same color with another opacity, from 0 to 1. */
export function withAlpha(color: number, opacity: number): number {
    return (((byte(opacity * 255) << 24) | (color & 0xffffff)) >>> 0) as number
}

/** The color the way React Native writes it: red, green, blue and alpha in hex. */
export function cssColor(color: number): string {
    const rgb = (color & 0xffffff).toString(16).padStart(6, '0')
    const alpha = (color >>> 24).toString(16).padStart(2, '0')
    return `#${rgb}${alpha}`
}
