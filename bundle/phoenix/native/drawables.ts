import { hostBridge } from '../host'

/**
 * Discord's images in Phoenix.
 *
 * Phoenix ships a list that says which Android drawable replaced which image of the React Native client, and a list
 * with their sizes. Duskcord reads both from the installed Discord, so they always fit its version.
 */

export interface Drawable {
    /** The address a Phoenix image view takes. */
    uri: string
    width: number
    height: number
}

interface Tables {
    /** Drawable names by the lowercase name of the React Native image, with and without its folders. */
    byImage: Map<string, string>
    drawables: Set<string>
    sizes: Map<string, [width: number, height: number]>
}

let tables: Tables | undefined

/** Folders of Discord's icons. An icon wins when two images share a file name. */
const IconFolder = '_generated_images_'

/**
 * Images that the list can't tell apart, by their lowercase name. The list joins folders and file names with the
 * same underscore, so `Discord`, the logo of the tab bar, ends like the longer file name of a wordmark.
 */
const Corrections: Record<string, string> = {
    discord: 'rn_settings_discord_tab',
}

function read(): Tables {
    const byImage = new Map<string, string>()
    const drawables = new Set<string>()
    const sizes = new Map<string, [number, number]>()

    let lists: { aliases?: string; sizes?: string } | null = null
    try {
        const answer = JSON.parse(
            hostBridge(
                JSON.stringify({
                    duskcord: {
                        method: 'duskcord.phoenix.drawables',
                        args: [],
                    },
                }),
            ),
        )
        lists = answer.result ?? null
    } catch {}

    for (const line of (lists?.aliases ?? '').split('\n')) {
        // drawable <name in Phoenix> <path of the React Native image, in lowercase, joined with underscores>
        const [kind, drawable, image] = line.trim().split(' ')
        if (kind !== 'drawable' || !drawable || !image) continue

        drawables.add(drawable)

        const icon = image.includes(IconFolder)
        for (let at = 0; at !== -1; at = image.indexOf('_', at) + 1 || -1) {
            const ending = image.slice(at)
            if (icon || !byImage.has(ending)) byImage.set(ending, drawable)
        }
    }

    for (const line of (lists?.sizes ?? '').split('\n')) {
        const [drawable, width, height] = line.trim().split(' ')
        if (!drawable) continue

        drawables.add(drawable)
        sizes.set(drawable, [Number(width) || 24, Number(height) || 24])
    }

    return { byImage, drawables, sizes }
}

/** The drawable for an image name of the React Native client such as `CopyIcon`, or for a Phoenix name. */
export function findDrawable(name: string): Drawable | undefined {
    tables ??= read()

    // React Native writes `CircleCheckIcon-primary`. Phoenix's list has it without the hyphen. An icon of two parts
    // is asked for by its plain name too, which is its main part.
    const key = name.toLowerCase()
    const plain = key.replace(/-/g, '')
    const corrected = Corrections[key]
    const drawable =
        corrected && tables.drawables.has(corrected)
            ? corrected
            : tables.drawables.has(key)
              ? key
              : (tables.byImage.get(key) ??
                tables.byImage.get(plain) ??
                tables.byImage.get(`${plain}primary`))
    if (!drawable) return

    const [width, height] = tables.sizes.get(drawable) ?? [24, 24]
    return { uri: `res://${drawable}`, width, height }
}
