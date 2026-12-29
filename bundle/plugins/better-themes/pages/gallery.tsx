import { Design } from '@duskcord/discord/design'
import { useEffect, useMemo, useReducer } from 'react'
import { Pressable, View } from 'react-native'
import { compile } from '../language/compile'
import { getColorTables, getCurrentBase } from '../runtime'
import { useKit } from './kit'
import { useLatest } from './model'
import { MiniPreview, readLook } from './preview'
import type { ColorTables } from '../language/palette'
import type { Look } from './preview'

/** Themes that nobody has yet, each with a picture of how it looks. */

export interface GalleryItem {
    name: string
    about?: string
    code: string
    /** What the new theme is called, if not like this. */
    themeName?: string
}

/** The looks for the colors that Discord has. They are the same until Discord gets other ones. */
const known = new WeakMap<ColorTables, Map<string, Look>>()

function getKnown() {
    const tables = getColorTables()
    let looks = known.get(tables)
    if (!looks) known.set(tables, (looks = new Map()))
    return looks
}

/**
 * The looks of themes as far as they are ready.
 *
 * Each takes a moment, so the page is there first, and then gets one after the other.
 */
export function useLooks(items: readonly GalleryItem[]) {
    const [, update] = useReducer((count: number) => count + 1, 0)
    const looks = getKnown()
    const next = items.find(({ code }) => !looks.has(code))

    useEffect(() => {
        if (!next) return
        const timer = setTimeout(() => {
            looks.set(
                next.code,
                readLook(
                    compile(next.code, getColorTables(), {
                        base: getCurrentBase(),
                    }),
                ),
            )
            update()
        })
        return () => clearTimeout(timer)
    })
    return (item: GalleryItem) => looks.get(item.code)
}

/** A theme to take, as a card with its picture. */
export function GalleryCard({
    item,
    look,
    onPress,
}: {
    item: GalleryItem
    /** Nothing while it isn't ready yet. */
    look: Look | undefined
    onPress(item: GalleryItem): void
}) {
    const styles = useKit()
    const press = useLatest(onPress)
    return useMemo(
        () => (
            <Pressable
                accessibilityLabel={item.name}
                accessibilityRole="button"
                onPress={() => press(item)}
                style={({ pressed }) => [
                    styles.card,
                    { flex: 1, padding: 10, gap: 8 },
                    pressed && { opacity: 0.6 },
                ]}
            >
                {look ? (
                    <MiniPreview height={76} look={look} width="100%" />
                ) : (
                    <View
                        style={[{ height: 76, borderRadius: 10 }, styles.soft]}
                    />
                )}
                <View>
                    <Design.Text
                        color="text-strong"
                        lineClamp={1}
                        variant="text-md/semibold"
                    >
                        {item.name}
                    </Design.Text>
                    {item.about !== undefined && (
                        <Design.Text
                            color="text-muted"
                            lineClamp={2}
                            variant="text-xs/medium"
                        >
                            {item.about}
                        </Design.Text>
                    )}
                </View>
            </Pressable>
        ),
        [item, look, press, styles],
    )
}
