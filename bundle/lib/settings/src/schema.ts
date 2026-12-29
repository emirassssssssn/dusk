// What a settings page is made of, and how saved values are checked. Nothing here draws or imports React,
// so a plugin can describe its settings while its file loads.
import { coerceFile, isChosenFile, isSameFile } from './file'
import type { UiIcon } from '@duskcord/ui'
import type { ReactNode } from 'react'
import type { ChosenFile } from './file'

/** A text, or a function that gives it, for a text that follows the language. */
export type SettingText = string | (() => string)

export const textOf = (text: SettingText | undefined) =>
    typeof text === 'function' ? text() : text

interface FieldBase<T> {
    label: SettingText
    /** Smaller text that explains the setting. */
    description?: SettingText
    /** Value before the user changes anything, and after a reset. */
    default: T
    /** Hides the setting while it gives `false`, such as for a part that another setting turns on. */
    isVisible?(values: any): boolean
    /** Shows the setting but takes no input while it gives `true`. */
    isDisabled?(values: any): boolean
}

export interface ToggleField extends FieldBase<boolean> {
    kind: 'toggle'
    icon?: UiIcon
}

export interface TextField extends FieldBase<string> {
    kind: 'text'
    placeholder?: SettingText
    maxLength?: number
    /** Hides the typed text, as for a password. */
    isSecret?: boolean
    /** Lets the text take more than one line. */
    isMultiline?: boolean
    /**
     * Checks a text before it is saved.
     * @returns What is wrong with the text, shown below the field, or nothing if the text is fine.
     */
    validate?(value: string): string | undefined | void
}

export interface NumberField extends FieldBase<number> {
    kind: 'number'
    min?: number
    max?: number
    /**
     * Distance of one press on the plus or minus button.
     * @default 1
     */
    step?: number
    /** Makes the shown text from the value, such as with a unit. Defaults to the number itself. */
    format?(value: number): string
}

export interface SliderField extends FieldBase<number> {
    kind: 'slider'
    min: number
    max: number
    /**
     * Distance between two values that the slider can stop at.
     * @default 1
     */
    step?: number
    /** Makes the shown text from the value, such as with a unit. Defaults to the number itself. */
    format?(value: number): string
}

export interface SelectOption<V extends string | number = string | number> {
    value: V
    label: SettingText
    description?: SettingText
    icon?: UiIcon
}

export interface SelectField<V extends string | number = string | number>
    extends FieldBase<V> {
    kind: 'select'
    options: readonly SelectOption<V>[]
}

export interface MultiSelectField<V extends string | number = string | number>
    extends FieldBase<V[]> {
    kind: 'multiSelect'
    options: readonly SelectOption<V>[]
}

export interface ColorField extends FieldBase<string> {
    kind: 'color'
    /** Colors to choose from with one tap, each as `#rrggbb`. */
    presets?: readonly string[]
}

export interface ListField extends FieldBase<string[]> {
    kind: 'list'
    placeholder?: SettingText
    /** Most entries the list takes. */
    maxItems?: number
    /** Most letters of one entry. */
    maxLength?: number
    /**
     * Checks an entry before it is added.
     * @returns What is wrong with the entry, or nothing if the entry is fine.
     */
    validate?(item: string): string | undefined | void
}

/**
 * A file that the user chooses on the phone. The setting holds a copy in the app's own files, or `null` before a
 * file is chosen. The copy of a plugin's setting is in the plugin's storage, so it goes with the plugin's data, and
 * a copy that the setting doesn't hold anymore is deleted.
 */
export interface FileField extends FieldBase<ChosenFile | null> {
    kind: 'file'
    /**
     * Kinds of file that the chooser offers and the setting takes, such as `image/*` or `audio/mpeg`.
     * Every kind when left out.
     */
    types?: readonly string[]
    /**
     * Largest file in bytes.
     * @default 26214400 (25 MiB)
     */
    maxSize?: number
}

/** A part of the page that holds a value. */
export type ValueField =
    | ToggleField
    | TextField
    | NumberField
    | SliderField
    | SelectField<any>
    | MultiSelectField<any>
    | ColorField
    | ListField
    | FileField

/** Starts a group of settings with a title. The settings after it belong to the group. */
export interface SectionItem {
    kind: 'section'
    title?: SettingText
    description?: SettingText
}

export interface ButtonItem {
    kind: 'button'
    label: SettingText
    description?: SettingText
    icon?: UiIcon
    /** `danger` is for an action that deletes or can't be undone. */
    variant?: 'default' | 'danger'
    isVisible?(values: any): boolean
    isDisabled?(values: any): boolean
    onPress(settings: any): void
}

/** A paragraph of muted text between settings. */
export interface NoteItem {
    kind: 'note'
    text: SettingText
    isVisible?(values: any): boolean
}

/** A part that the plugin draws itself. */
export interface CustomItem {
    kind: 'custom'
    isVisible?(values: any): boolean
    render(settings: any): ReactNode
}

/** A row that opens a page with more settings. Their values are saved next to the others. */
export interface PageItem<S extends SettingsSchema = SettingsSchema> {
    kind: 'page'
    title: SettingText
    description?: SettingText
    icon?: UiIcon
    isVisible?(values: any): boolean
    items: S
}

export type LayoutItem =
    | SectionItem
    | ButtonItem
    | NoteItem
    | CustomItem
    | PageItem<any>

export type SettingsItem = ValueField | LayoutItem

/** The parts of a settings page by key, in the order they show. */
export type SettingsSchema = { [key: string]: SettingsItem }

type UnionToIntersection<U> = (
    U extends unknown
        ? (value: U) => void
        : never
) extends (value: infer I) => void
    ? I
    : never

type Simplify<T> = { [K in keyof T]: T[K] } & {}

type OwnValues<S> = {
    -readonly [K in keyof S as S[K] extends { default: unknown }
        ? K
        : never]: S[K] extends { default: infer T } ? T : never
}

type PageValues<S> = UnionToIntersection<
    {
        [K in keyof S]: S[K] extends { kind: 'page'; items: infer P }
            ? SettingsValues<P>
            : never
    }[keyof S]
>

/** The values of a schema by key. Settings of a page inside it count as its own. */
export type SettingsValues<S> = Simplify<
    OwnValues<S> & (unknown extends PageValues<S> ? unknown : PageValues<S>)
>

const ValueKinds = new Set<string>([
    'toggle',
    'text',
    'number',
    'slider',
    'select',
    'multiSelect',
    'color',
    'list',
    'file',
])

export const isValueField = (item: SettingsItem): item is ValueField =>
    ValueKinds.has(item.kind)

/**
 * Returns every setting of a schema that holds a value, with the pages inside it opened up.
 *
 * @throws If two settings have the same key, which can happen with a page.
 */
export function getFields(schema: SettingsSchema): Map<string, ValueField> {
    const fields = new Map<string, ValueField>()

    const visit = (items: SettingsSchema) => {
        for (const [key, item] of Object.entries(items))
            if (isValueField(item)) {
                if (fields.has(key))
                    throw new Error(`Two settings have the key "${key}"`)
                fields.set(key, item)
            } else if (item.kind === 'page') visit(item.items)
    }

    visit(schema)
    return fields
}

/** Returns the default value of every setting. Lists are new each time. */
export function getDefaults(
    fields: Map<string, ValueField>,
): Record<string, unknown> {
    const values: Record<string, unknown> = {}
    for (const [key, field] of fields) values[key] = copyValue(field.default)
    return values
}

// A function declaration, as the build reads `<T>(` in front of an arrow function as the start of an element
function copyValue<T>(value: T): T {
    return (Array.isArray(value) ? [...value] : value) as T
}

const HexColor = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i

const clamp = (value: number, min = -Infinity, max = Infinity) =>
    Math.min(max, Math.max(min, value))

/** Moves a value to the nearest stop of a slider, without the tail that fractions leave. */
function snap(value: number, min: number, step: number) {
    if (!(step > 0)) return value
    const snapped = min + Math.round((value - min) / step) * step
    return Number(snapped.toFixed(10))
}

/**
 * Returns {@link value} as a value that the setting can hold, or `undefined` if it is none.
 *
 * Numbers move into their range, texts lose what is too long, and lists lose entries the setting doesn't know.
 */
export function coerceValue(field: ValueField, value: unknown): unknown {
    switch (field.kind) {
        case 'toggle':
            return typeof value === 'boolean' ? value : undefined

        case 'text':
            if (typeof value !== 'string') return
            return field.maxLength ? value.slice(0, field.maxLength) : value

        case 'number':
            if (typeof value !== 'number' || !Number.isFinite(value)) return
            return clamp(value, field.min, field.max)

        case 'slider':
            if (typeof value !== 'number' || !Number.isFinite(value)) return
            return clamp(
                snap(value, field.min, field.step ?? 1),
                field.min,
                field.max,
            )

        case 'select':
            return field.options.some(option => option.value === value)
                ? value
                : undefined

        case 'multiSelect': {
            if (!Array.isArray(value)) return
            const known = field.options.map(option => option.value)
            // The order of the options, each one once
            return known.filter(option => value.includes(option))
        }

        case 'color':
            return typeof value === 'string' && HexColor.test(value)
                ? value.toLowerCase()
                : undefined

        case 'list': {
            if (!Array.isArray(value)) return
            const items: string[] = []

            for (const entry of value) {
                if (typeof entry !== 'string') continue
                const item = (
                    field.maxLength ? entry.slice(0, field.maxLength) : entry
                ).trim()
                if (item && !items.includes(item)) items.push(item)
            }

            return field.maxItems ? items.slice(0, field.maxItems) : items
        }

        case 'file':
            return coerceFile(value)
    }
}

/**
 * Makes the values of every setting from what was saved.
 * A saved value that the setting can't hold anymore gives way to the default.
 */
export function readValues(
    fields: Map<string, ValueField>,
    saved: unknown,
): Record<string, unknown> {
    const values = getDefaults(fields)
    if (!saved || typeof saved !== 'object') return values

    for (const [key, field] of fields) {
        if (!Object.hasOwn(saved, key)) continue
        const value = coerceValue(
            field,
            (saved as Record<string, unknown>)[key],
        )
        if (value !== undefined) values[key] = value
    }

    return values
}

/** Says whether two values of a setting are the same, with lists compared entry by entry and files by their facts. */
export function isSameValue(a: unknown, b: unknown) {
    if (Array.isArray(a) && Array.isArray(b))
        return a.length === b.length && a.every((item, i) => item === b[i])
    if (isChosenFile(a) || isChosenFile(b)) return isSameFile(a, b)
    return a === b
}

/// BUILDERS

type Options<F extends { kind: string }> = Omit<F, 'kind'>

/**
 * Makes the parts of a settings page.
 *
 * @example
 * ```ts
 * const schema = defineSettings({
 *     isLoud: field.toggle({ label: 'Loud', default: false }),
 *     volume: field.slider({ label: 'Volume', default: 50, min: 0, max: 100 }),
 * })
 * ```
 */
export const field = {
    /** A switch. */
    toggle: (options: Options<ToggleField>): ToggleField => ({
        ...options,
        kind: 'toggle',
    }),
    /** A text field. */
    text: (options: Options<TextField>): TextField => ({
        ...options,
        kind: 'text',
    }),
    /** A number with a plus and a minus button. */
    number: (options: Options<NumberField>): NumberField => ({
        ...options,
        kind: 'number',
    }),
    /** A number on a slider. */
    slider: (options: Options<SliderField>): SliderField => ({
        ...options,
        kind: 'slider',
    }),
    /** One choice from a list. */
    select: <const V extends string | number>(
        options: Omit<Options<SelectField<V>>, 'default'> & {
            default: NoInfer<V>
        },
    ): SelectField<V> => ({ ...options, kind: 'select' }),
    /** Any number of choices from a list. */
    multiSelect: <const V extends string | number>(
        options: Omit<Options<MultiSelectField<V>>, 'default'> & {
            default: NoInfer<V>[]
        },
    ): MultiSelectField<V> => ({ ...options, kind: 'multiSelect' }),
    /** A color as `#rrggbb`. */
    color: (options: Options<ColorField>): ColorField => ({
        ...options,
        kind: 'color',
    }),
    /** A list of short texts that the user adds and removes. */
    list: (options: Options<ListField>): ListField => ({
        ...options,
        kind: 'list',
    }),
    /** A file that the user chooses on the phone. It starts without a file. */
    file: (options: Omit<Options<FileField>, 'default'>): FileField => ({
        ...options,
        default: null,
        kind: 'file',
    }),
    /** Starts a group of settings with a title. */
    section: (
        title?: SettingText,
        options?: Omit<Options<SectionItem>, 'title'>,
    ): SectionItem => ({ ...options, title, kind: 'section' }),
    /** A row that runs code on a press. */
    button: (options: Options<ButtonItem>): ButtonItem => ({
        ...options,
        kind: 'button',
    }),
    /** A paragraph of muted text. */
    note: (
        text: SettingText,
        options?: Omit<Options<NoteItem>, 'text'>,
    ): NoteItem => ({
        ...options,
        text,
        kind: 'note',
    }),
    /** A part that the plugin draws itself. */
    custom: (
        render: CustomItem['render'],
        options?: Omit<Options<CustomItem>, 'render'>,
    ): CustomItem => ({ ...options, render, kind: 'custom' }),
    /** A row that opens a page with more settings. */
    page: <const S extends SettingsSchema>(
        options: Options<PageItem<S>>,
    ): PageItem<S> => ({ ...options, kind: 'page' }),
}

/**
 * Checks a schema and gives it back with its types.
 *
 * @throws If two settings have the same key, or a default is not a value that its setting can hold.
 */
export function defineSettings<const S extends SettingsSchema>(schema: S): S {
    for (const [key, item] of getFields(schema)) {
        const value = coerceValue(item, item.default)
        if (value === undefined || !isSameValue(value, item.default))
            throw new Error(
                `The default of the setting "${key}" is not a value that it can hold`,
            )
    }

    return schema
}
