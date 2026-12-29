import { useMemo } from 'react'
import { Blank, createPresetCode, Presets } from '../studio/presets'
import { GalleryCard, useLooks } from './gallery'
import { Grid, Section } from './kit'
import { Screen } from './navigation'
import { Hint } from './ui'
import type { Base } from '../language/palette'
import type { Preset } from '../studio/presets'
import type { GalleryItem } from './gallery'
import type { Navigation } from './navigation'

/** The themes of Discord by the names that Discord shows. */
export const BaseLabels: Record<Base, string> = {
    dark: 'Dark',
    ash: 'Ash',
    onyx: 'Onyx',
    light: 'Light',
}

const toItems = (
    presets: readonly Preset[],
    about: (preset: Preset) => string,
    themeName?: string,
) =>
    presets.map(
        (preset): GalleryItem => ({
            name: preset.name,
            about: about(preset),
            code: createPresetCode(preset),
            themeName,
        }),
    )

/** The first step of a new theme: a look to start from. */
export default function CreatePage({
    nav,
    onChoose,
}: {
    nav: Navigation
    onChoose(item: GalleryItem): void
}) {
    const [blank, styles] = useMemo(
        () => [
            toItems(Blank, () => 'As Discord has it', 'My theme'),
            toItems(Presets, ({ base }) => `On ${BaseLabels[base]}`),
        ],
        [],
    )
    const all = useMemo(() => [...blank, ...styles], [blank, styles])
    const getLook = useLooks(all)

    const cards = (items: GalleryItem[]) => (
        <Grid>
            {items.map(item => (
                <GalleryCard
                    item={item}
                    key={item.name}
                    look={getLook(item)}
                    onPress={onChoose}
                />
            ))}
        </Grid>
    )

    return (
        <Screen nav={nav} title="New theme">
            <Hint>
                Choose a look to start from. You can change everything about it
                in the Studio afterwards.
            </Hint>
            <Section
                about="Nothing is changed yet, so every color is yours to choose."
                title="Start plain"
            >
                {cards(blank)}
            </Section>
            <Section
                about="A few colors that go well together."
                title="Start with colors"
            >
                {cards(styles)}
            </Section>
        </Screen>
    )
}
