import { isPattern, matches } from './match'
import type { Hex } from './color'
import type { Picture, Value } from './evaluate'
import type { Base } from './palette'
import type { StyleValue } from './style-props'
import type { Problem } from './syntax'

/** What a theme changes, ready to use. */
export interface CompiledTheme {
    info: ThemeInfo
    /** The theme of Discord that the colors are for. */
    base: Base
    /** Colors by the names that Discord uses in its code. */
    semantic: Record<string, Hex>
    raw: Record<string, Hex>
    sizes: NumberRule[]
    corners: NumberRule[]
    text: {
        family?: string
        codeFamily?: string
        scale?: number
        letterSpacing?: number
        /** For the height of all lines, where 1 is what Discord has. */
        lineSpacing?: number
        /** Steps from one weight to the next, for all texts. */
        boldness?: number
        rules: TextRule[]
    }
    layout: { spacing?: number; shadows?: boolean; borders?: number }
    icons: IconRule[]
    styles: StyleRule[]
    chat: ChatRule
    /** Sites that the theme loads pictures from. */
    hosts: string[]
    problems: Problem[]
    /**
     * Works out a single value with the variables and colors of the theme.
     *
     * @param own What Discord has there.
     * @returns Neither a value nor a mistake for `default`.
     */
    read(text: string, own?: unknown): { value?: Value; mistake?: string }
}

export interface ThemeInfo {
    name?: string
    author?: string
    description?: string
    version?: string
    /** Without one, the theme follows the one that is chosen in Discord. */
    base?: Base
}

/** Works out a value from the one that Discord has. `undefined` keeps Discord's. */
export type Change<T> = (own: unknown) => T | undefined

export interface NumberRule {
    pattern: string
    change: Change<number>
}

export interface TextRule {
    pattern: string
    size?: Change<number>
    lineHeight?: Change<number>
    letterSpacing?: Change<number>
    family?: Change<string>
    /** From `100` to `900`. */
    weight?: Change<string>
    italic?: Change<boolean>
    uppercase?: Change<boolean>
}

export interface IconRule {
    pattern: string
    image?: Change<Picture>
    /** `none` shows a picture with its own colors. */
    color?: Change<Hex | 'none'>
    scale?: Change<number>
    rotate?: Change<number>
    opacity?: Change<number>
    flip?: Change<boolean>
    hidden?: Change<boolean>
}

export interface StyleRule {
    path: string
    key: string
    prop: string
    /** A pattern only changes what is there. A name can also add something. */
    canAdd: boolean
    change: Change<StyleValue>
}

export interface ChatRule {
    image?: string
    /** How much the color of the chat covers the picture, from 0 to 1. */
    dim?: number
    /** The color that covers the picture, in place of the one of the chat. */
    tint?: Hex
    blur?: number
    fit?: 'cover' | 'contain' | 'stretch' | 'center' | 'repeat'
}

export interface CompileOptions {
    /** For a theme that doesn't say which one it needs. */
    base?: Base
    /** For somebody who wants to fix mistakes. Takes longer. */
    known?: KnownNames
}

/** Names that Discord has, to find mistakes. Those that are missing here aren't checked. */
export interface KnownNames {
    sizes?: ReadonlySet<string>
    texts?: ReadonlySet<string>
    icons?: ReadonlySet<string>
    /** Only those that were on the screen already. */
    paths?: readonly string[]
}

const defined = <T extends object>(values: T): Partial<T> =>
    Object.fromEntries(
        Object.entries(values).filter(([, value]) => value !== undefined),
    ) as Partial<T>

/**
 * Puts themes on top of each other, the last one on top.
 *
 * The first one says which theme of Discord all of them are for, and its name and mistakes stay.
 * Among the rules for the same thing, a name still says more than a pattern, whichever theme has it.
 */
export function mergeThemes(themes: readonly CompiledTheme[]): CompiledTheme {
    const [main, ...layers] = themes
    if (!main) throw new Error('There is no theme to merge')
    if (!layers.length) return main

    const merged: CompiledTheme = {
        ...main,
        semantic: { ...main.semantic },
        raw: { ...main.raw },
        sizes: [...main.sizes],
        corners: [...main.corners],
        text: { ...main.text, rules: [...main.text.rules] },
        layout: { ...main.layout },
        icons: [...main.icons],
        styles: [...main.styles],
        chat: { ...main.chat },
        hosts: [...main.hosts],
    }
    for (const layer of layers) {
        Object.assign(merged.semantic, layer.semantic)
        Object.assign(merged.raw, layer.raw)
        merged.sizes.push(...layer.sizes)
        merged.corners.push(...layer.corners)
        merged.icons.push(...layer.icons)
        merged.styles.push(...layer.styles)
        const { rules, ...text } = layer.text
        Object.assign(merged.text, defined(text))
        merged.text.rules.push(...rules)
        Object.assign(merged.layout, defined(layer.layout))
        Object.assign(merged.chat, defined(layer.chat))
        for (const host of layer.hosts)
            if (!merged.hosts.includes(host)) merged.hosts.push(host)
    }
    return merged
}

/** The rules for a name. Patterns come first, so the last one says the most. */
export const findRules = <T extends { pattern: string }>(
    rules: readonly T[],
    name: string,
): T[] => [
    ...rules.filter(
        ({ pattern }) => isPattern(pattern) && matches(pattern, name),
    ),
    ...rules.filter(({ pattern }) => pattern === name),
]

/**
 * Icons with two colors have a picture for each, such as
 * `CircleCheckIcon-primary` and `CircleCheckIcon-secondary`.
 *
 * @returns The icon that a picture is a part of.
 */
export const getLayeredIcon = (name: string) =>
    /^(.+Icon)-(?:primary|secondary|tertiary)$/.exec(name)?.[1]

/** All values for a name in one rule, where a later one replaces an earlier one. */
export const mergeRules = <T extends { pattern: string }>(
    rules: readonly T[],
    name: string,
): Partial<T> => Object.assign({}, ...findRules(rules, name))
