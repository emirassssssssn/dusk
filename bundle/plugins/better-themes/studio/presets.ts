import { quote } from '../language/edit'
import type { Base, Palette } from '../language/palette'

/**
 * Looks to start a theme from.
 *
 * Each is only a few colors, so the theme that comes out of it is easy to read and to change.
 */

export interface Preset extends Palette {
    name: string
    base: Base
}

/** Nothing but the colors of Discord, for people who want to choose all of them. */
export const Blank: readonly Preset[] = [
    { name: 'Dark', base: 'dark' },
    { name: 'Ash', base: 'ash' },
    { name: 'Onyx', base: 'onyx' },
    { name: 'Light', base: 'light' },
]

export const Presets: readonly Preset[] = [
    {
        name: 'Midnight',
        base: 'onyx',
        background: '#0b1020',
        text: '#dfe6ff',
        accent: '#5b8cff',
        link: '#7fd0ff',
    },
    {
        name: 'Graphite',
        base: 'dark',
        background: '#17181c',
        text: '#e3e5ea',
        accent: '#8f9bb3',
        link: '#b6c4e0',
    },
    {
        name: 'Forest',
        base: 'dark',
        background: '#10201b',
        text: '#d7e8df',
        accent: '#4fb286',
        link: '#8fdcc0',
        positive: '#6ddf9a',
    },
    {
        name: 'Sunset',
        base: 'dark',
        background: '#1f1418',
        text: '#f5e3da',
        accent: '#ff7a59',
        link: '#ffb86b',
        warning: '#ffd166',
    },
    {
        name: 'Rose',
        base: 'dark',
        background: '#1d1418',
        text: '#f6e1ea',
        accent: '#ff6b9d',
        link: '#ffa8c5',
        danger: '#ff5c7a',
    },
    {
        name: 'Ocean',
        base: 'dark',
        background: '#0c1c24',
        text: '#d9eef5',
        accent: '#2ec4d6',
        link: '#7ad7ff',
        positive: '#3ddc97',
    },
    {
        name: 'Grape',
        base: 'dark',
        background: '#171326',
        text: '#e7e1f7',
        accent: '#a78bfa',
        link: '#c9b8ff',
    },
    {
        name: 'Amber',
        base: 'dark',
        background: '#1b1710',
        text: '#f2e8d5',
        accent: '#f5b83d',
        link: '#ffd98a',
        warning: '#ff9f43',
    },
    {
        name: 'Crimson',
        base: 'onyx',
        background: '#140c0e',
        text: '#f3dfe1',
        accent: '#e5484d',
        link: '#ff9aa2',
        danger: '#ff6b6b',
    },
    {
        name: 'Neon',
        base: 'onyx',
        background: '#07060d',
        text: '#e9e6ff',
        accent: '#b14cff',
        link: '#36e2ff',
        positive: '#39ff88',
        warning: '#ffe14d',
        danger: '#ff3d81',
    },
    {
        name: 'Frost',
        base: 'ash',
        background: '#2e3440',
        text: '#d8dee9',
        accent: '#88c0d0',
        link: '#8fbcbb',
        positive: '#a3be8c',
        warning: '#ebcb8b',
        danger: '#bf616a',
    },
    {
        name: 'Mocha',
        base: 'dark',
        background: '#1e1e2e',
        text: '#cdd6f4',
        accent: '#cba6f7',
        link: '#89b4fa',
        positive: '#a6e3a1',
        warning: '#f9e2af',
        danger: '#f38ba8',
    },
    {
        name: 'Mint',
        base: 'light',
        background: '#f2fbf7',
        text: '#17332a',
        accent: '#1f9d76',
        link: '#0b7a8c',
    },
    {
        name: 'Paper',
        base: 'light',
        background: '#f6efe1',
        text: '#3b3129',
        accent: '#a4552f',
        link: '#8a3f1d',
    },
    {
        name: 'Sky',
        base: 'light',
        background: '#f3f8ff',
        text: '#1b2a41',
        accent: '#2f6fed',
        link: '#1a56c4',
    },
    {
        name: 'Sakura',
        base: 'light',
        background: '#fff5f8',
        text: '#432a34',
        accent: '#e0558f',
        link: '#b83a72',
    },
]

const PaletteNames = [
    'background',
    'text',
    'accent',
    'link',
    'positive',
    'warning',
    'danger',
] as const

/** The code of a new theme with the colors of a preset. */
export function createPresetCode(preset: Preset, name = preset.name): string {
    const colors = PaletteNames.flatMap(key =>
        preset[key] ? [`    ${key}: ${preset[key]};`] : [],
    )
    const palette = colors.length
        ? `\npalette {\n${colors.join('\n')}\n}\n`
        : ''
    return `@theme {\n    name: ${quote(name)};\n    base: ${preset.base};\n}\n${palette}`
}
