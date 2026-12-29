// Order of the parts on a settings page. Nothing here draws.
import { textOf } from './schema'
import type {
    ButtonItem,
    ColorField,
    CustomItem,
    FileField,
    ListField,
    MultiSelectField,
    NoteItem,
    NumberField,
    PageItem,
    SelectField,
    SettingsSchema,
    SliderField,
    TextField,
    ToggleField,
} from './schema'

/** Choices that still show as a list on the page itself. A longer list opens on a page of its own. */
export const MaxInlineOptions = 5

/** A part that is one row of a group. */
export type RowItem =
    | ToggleField
    | NumberField
    | ButtonItem
    | PageItem
    | SelectField

/** A part that stands alone on the page. */
export type PartItem =
    | TextField
    | SliderField
    | SelectField
    | MultiSelectField
    | ColorField
    | ListField
    | FileField
    | NoteItem
    | CustomItem

export type SettingsBlock =
    | {
          type: 'rows'
          key: string
          title?: string
          description?: string
          rows: [key: string, item: RowItem][]
      }
    | { type: 'part'; key: string; item: PartItem }
    | { type: 'heading'; key: string; title?: string; description?: string }

const isRow = (item: SettingsSchema[string]): item is RowItem =>
    item.kind === 'toggle' ||
    item.kind === 'number' ||
    item.kind === 'button' ||
    item.kind === 'page' ||
    (item.kind === 'select' && item.options.length > MaxInlineOptions)

/**
 * Puts the visible parts of a page in blocks: rows that follow each other make one group, and every other part
 * stands alone. The title of a section goes to the group after it, or shows as a heading above a part.
 */
export function layoutOf(
    items: SettingsSchema,
    values: object,
): SettingsBlock[] {
    const blocks: SettingsBlock[] = []
    /** Group that the next row joins. */
    let rows: Extract<SettingsBlock, { type: 'rows' }> | undefined
    /** Section that waits for its first part. */
    let section:
        | { key: string; title?: string; description?: string }
        | undefined

    for (const [key, item] of Object.entries(items)) {
        if (item.kind === 'section') {
            // A section without a part shows nothing
            rows = undefined
            section = {
                key,
                title: textOf(item.title),
                description: textOf(item.description),
            }
            continue
        }

        if ('isVisible' in item && item.isVisible?.(values) === false) continue

        if (isRow(item)) {
            if (!rows) {
                rows = { type: 'rows', key: section?.key ?? key, rows: [] }
                if (section) {
                    rows.title = section.title
                    rows.description = section.description
                    section = undefined
                }
                blocks.push(rows)
            }

            rows.rows.push([key, item])
            continue
        }

        rows = undefined
        if (section) {
            if (section.title || section.description)
                blocks.push({ type: 'heading', ...section })
            section = undefined
        }

        blocks.push({ type: 'part', key, item: item as PartItem })
    }

    return blocks
}

/** Adds a step to a number without the tail that fractions leave, and keeps it in its range. */
export function stepNumber(
    value: number,
    by: number,
    min = -Infinity,
    max = Infinity,
) {
    const next = Number((value + by).toFixed(10))
    return Math.min(max, Math.max(min, next))
}

/** Returns what is wrong with a new entry of a list, or nothing if the list takes it. */
export function checkListItem(
    field: ListField,
    items: readonly string[],
    entry: string,
    texts: { full(max: number): string; hasItem: string },
): string | undefined {
    if (field.maxItems && items.length >= field.maxItems)
        return texts.full(field.maxItems)
    if (items.includes(entry)) return texts.hasItem
    return field.validate?.(entry) || undefined
}
