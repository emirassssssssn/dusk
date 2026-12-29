import { fromOklab, getHue, toOklab } from '../language/color'
import type { Hex } from '../language/color'
import type { Palette } from '../language/palette'

/**
 * Colors that go well with one color.
 *
 * All of it happens in OKLab, where a step looks the same for every hue.
 * So a background is as dark for yellow as it is for blue.
 */

export interface Idea {
    name: string
    /** What it does, in a few words. */
    about: string
    palette: Required<Pick<Palette, 'background' | 'accent' | 'link'>>
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180

/** A color from how light it is, how colorful, and its hue in degrees. */
export const fromLch = (lightness: number, chroma: number, hue: number): Hex =>
    fromOklab({
        l: lightness,
        a: chroma * Math.cos(toRadians(hue)),
        b: chroma * Math.sin(toRadians(hue)),
    })

/** How colorful a color is, as the distance from gray. */
const getChroma = (hex: Hex) => {
    const { a, b } = toOklab(hex)
    return Math.hypot(a, b)
}

/** How light a background is, and how much of the hue it has. */
const Backgrounds = {
    dark: { soft: [0.21, 0.02], deep: [0.15, 0.035], plain: [0.2, 0] },
    light: { soft: [0.975, 0.012], deep: [0.95, 0.03], plain: [0.98, 0] },
} as const

/** A link has to be readable on the background, so it is lighter on a dark one. */
const LinkLightness = { dark: 0.8, light: 0.5 }

/**
 * Whole palettes around an accent color.
 *
 * @param isLight Whether they are for a light Discord.
 */
export function createIdeas(accent: Hex, isLight: boolean): Idea[] {
    const hue = getHue(accent)
    // A gray accent has no hue to build on, so the colors next to it stay gray too
    const chroma = getChroma(accent)
    const strength = Math.min(1, chroma / 0.04)

    const mode = isLight ? 'light' : 'dark'
    const background = (kind: keyof typeof Backgrounds.dark, turn = 0) => {
        const [lightness, tint] = Backgrounds[mode][kind]
        return fromLch(lightness, tint * strength, hue + turn)
    }
    const link = (turn: number) =>
        fromLch(
            LinkLightness[mode],
            Math.max(0.09, Math.min(chroma, 0.14)) * strength,
            hue + turn,
        )

    const idea = (
        name: string,
        about: string,
        back: Hex,
        turn: number,
    ): Idea => ({
        name,
        about,
        palette: { background: back, accent, link: link(turn) },
    })

    return [
        idea('Soft', 'A hint of the accent everywhere', background('soft'), 0),
        idea('Deep', 'Dark and full of color', background('deep'), 20),
        idea('Plain', 'Gray, so the accent stands out', background('plain'), 0),
        idea(
            'Neighbors',
            'Colors that lie next to it',
            background('soft', 30),
            -40,
        ),
        idea(
            'Opposite',
            'With the color across from it',
            background('soft'),
            180,
        ),
        idea(
            'Three',
            'Three colors, evenly apart',
            background('soft', -120),
            120,
        ),
    ]
}

/** A palette that nobody chose. */
export function createRandomIdea(
    isLight: boolean,
    random: () => number = Math.random,
): Idea {
    const hue = random() * 360
    const accent = fromLch(
        isLight ? 0.55 + random() * 0.1 : 0.66 + random() * 0.12,
        0.13 + random() * 0.07,
        hue,
    )
    const ideas = createIdeas(accent, isLight)
    return {
        ...ideas[Math.floor(random() * ideas.length) % ideas.length]!,
        name: 'Surprise',
    }
}
