import { Design } from '@duskcord/discord/design'
import { useEffect, useState } from 'react'
import { DefaultAuto, getMinutes, getPeriod, showTime } from '../auto'
import { getLibrary, setAuto } from '../library'
import { Card, MenuRow, Section } from './kit'
import { compileSaved, getName, save, useDelayed, useLibrary } from './model'
import { Screen } from './navigation'
import { Row } from './rows'
import { closeSheet, Hint, NumberSlider, openSheet, Sheet } from './ui'
import type { AutoThemes, Period } from '../auto'
import type { Navigation } from './navigation'

const OwnLook = "Discord's own look"
const SheetKey = 'AUTO_THEME'
/** The sliders move in steps of this many minutes. */
const Step = 30

const Periods: Readonly<
    Record<Period, { title: string; start: 'dayStart' | 'nightStart' }>
> = {
    day: { title: 'Day', start: 'dayStart' },
    night: { title: 'Night', start: 'nightStart' },
}

/** The name of a theme of the library, for a row. */
function nameOf(id: string | null): string {
    const saved = getLibrary().themes.find(theme => theme.id === id)
    return saved ? getName(compileSaved(saved)) : OwnLook
}

/** Changes the automatic themes, and has the right theme chosen again at once. */
const change = (auto: AutoThemes, next: Partial<AutoThemes>) =>
    save(setAuto({ ...auto, ...next, last: undefined }))

/**
 * One theme for the day, and one for the night.
 *
 * The theme changes while the app is open at that time, or the next time that it opens.
 */
export default function AutoPage({ nav }: { nav: Navigation }) {
    const { auto, active, themes } = useLibrary()

    return (
        <Screen nav={nav} title="Day and night">
            <Hint>
                Discord can wear one theme by day and another one by night. The
                clock of your phone decides.
            </Hint>
            <Design.TableRowGroup>
                <Design.TableSwitchRow
                    label="Change with the time of day"
                    onValueChange={isOn =>
                        save(
                            setAuto(
                                isOn
                                    ? // What is on now stays on until somebody chooses something else
                                      {
                                          ...DefaultAuto,
                                          day: active,
                                          night: active,
                                      }
                                    : undefined,
                            ),
                        )
                    }
                    subLabel={
                        themes.length
                            ? undefined
                            : 'There is no theme to choose yet'
                    }
                    value={auto !== undefined}
                />
            </Design.TableRowGroup>

            {auto && <PeriodSection auto={auto} period="day" />}
            {auto && <PeriodSection auto={auto} period="night" />}

            {auto && (
                <Hint>
                    When you choose another theme by hand, it stays until the
                    next change of day and night.
                </Hint>
            )}
        </Screen>
    )
}

/** The theme of one part of the day, and when it starts. */
function PeriodSection({ auto, period }: { auto: AutoThemes; period: Period }) {
    const { start, title } = Periods[period]
    const saved = auto[start]

    /** Where the finger is, while the library doesn't know yet. */
    const [moving, setMoving] = useState<number>()
    useEffect(() => setMoving(undefined), [saved])
    // The latest settings, as the other slider can have moved meanwhile
    const write = useDelayed((minutes: number) => {
        const latest = getLibrary().auto
        if (latest) change(latest, { [start]: minutes })
    })

    const minutes = moving ?? saved
    return (
        <Section
            about={
                getPeriod(auto, getMinutes()) === period
                    ? 'This is on right now.'
                    : undefined
            }
            title={title}
        >
            <Card isPlain>
                <MenuRow
                    icon="PaintPaletteIcon"
                    isLast
                    label={`Theme for the ${period}`}
                    onPress={() =>
                        openSheet(SheetKey, ThemePicker, {
                            title: `Theme for the ${period}`,
                            onChoose: id => {
                                const latest = getLibrary().auto
                                if (latest) change(latest, { [period]: id })
                            },
                        })
                    }
                    trailing={nameOf(auto[period])}
                />
            </Card>
            <Card>
                <NumberSlider
                    label={`${title} starts at`}
                    max={(24 * 60) / Step - 1}
                    min={0}
                    onChange={value => {
                        setMoving(value * Step)
                        write(value * Step)
                    }}
                    text={showTime(minutes)}
                    value={Math.round(minutes / Step)}
                />
            </Card>
        </Section>
    )
}

/** The themes to choose from, and Discord's own look. */
function ThemePicker({
    onChoose,
    title,
}: {
    onChoose(id: string | null): void
    title: string
}) {
    const { themes } = getLibrary()
    const choose = (id: string | null) => () => {
        closeSheet(SheetKey)
        onChoose(id)
    }
    return (
        <Sheet title={title}>
            <Design.TableRowGroup>
                <Row
                    about="No theme at that time"
                    label={OwnLook}
                    onPress={choose(null)}
                />
                {themes.map(({ id }) => (
                    <Row key={id} label={nameOf(id)} onPress={choose(id)} />
                ))}
            </Design.TableRowGroup>
        </Sheet>
    )
}
