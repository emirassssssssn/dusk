import { Design } from '@duskcord/discord/design'
import { View } from 'react-native'
import { getMinutes, getPeriod, showTime } from '../auto'
import { mergeThemes } from '../language/theme'
import { Card, Icon, IconBadge, Pill } from './kit'
import { getName } from './model'
import { RowStyle } from './ui'
import type { AutoThemes } from '../auto'
import type { CompiledTheme } from '../language/theme'

const OwnLook = "Discord's own look"

const count = (number: number, one: string, many: string) =>
    number === 1 ? `1 ${one}` : `${number} ${many}`

/** What a theme changes, in a few words. */
export function describeChanges(theme: CompiledTheme): string[] {
    const { chat, layout, text } = theme
    const colors =
        Object.keys(theme.semantic).length + Object.keys(theme.raw).length
    const parts = new Set(theme.styles.map(({ path }) => path)).size
    const hasText =
        text.rules.length > 0 ||
        Object.entries(text).some(
            ([name, value]) => name !== 'rules' && value !== undefined,
        )
    const hasShape =
        theme.corners.length > 0 ||
        theme.sizes.length > 0 ||
        Object.values(layout).some(value => value !== undefined)

    return [
        colors > 0 && count(colors, 'color', 'colors'),
        hasText && 'Fonts',
        hasShape && 'Shape',
        theme.icons.length > 0 && 'Icons',
        parts > 0 && count(parts, 'part', 'parts'),
        chat.image !== undefined && 'Chat picture',
    ].filter((words): words is string => typeof words === 'string')
}

/**
 * What Discord wears right now: the theme that is on, what lies on top of it, and when the next one comes.
 *
 * @param shown The theme that is on, then the ones on top of it. Empty without a theme.
 * @param next The name of the theme that the other part of the day has.
 */
export function NowCard({
    auto,
    next,
    shown,
}: {
    auto: AutoThemes | undefined
    next: string | undefined
    shown: readonly CompiledTheme[]
}) {
    const [main, ...layers] = shown
    const changes = main ? describeChanges(mergeThemes(shown)) : []
    const start =
        auto &&
        (getPeriod(auto, getMinutes()) === 'day'
            ? auto.nightStart
            : auto.dayStart)

    return (
        <Card>
            <View style={RowStyle}>
                <IconBadge
                    name={main ? 'CircleCheckIcon' : 'ThemeDarkIcon'}
                    tone={main ? 'positive' : 'neutral'}
                />
                <View style={{ flex: 1, gap: 2 }}>
                    <Design.Text color="text-muted" variant="text-xs/semibold">
                        ON NOW
                    </Design.Text>
                    <Design.Text
                        color="text-strong"
                        lineClamp={1}
                        variant="heading-md/bold"
                    >
                        {main ? getName(main) : OwnLook}
                    </Design.Text>
                    {layers.length > 0 && (
                        <Design.Text
                            color="text-muted"
                            lineClamp={2}
                            variant="text-sm/medium"
                        >
                            With {layers.map(getName).join(' and ')} on top
                        </Design.Text>
                    )}
                    {!main && (
                        <Design.Text
                            color="text-muted"
                            variant="text-sm/medium"
                        >
                            No theme is on. Tap on Use below to turn one on.
                        </Design.Text>
                    )}
                </View>
            </View>
            {changes.length > 0 && (
                <View style={[RowStyle, { flexWrap: 'wrap', gap: 6 }]}>
                    {changes.map(words => (
                        <Pill key={words} text={words} tone="accent" />
                    ))}
                </View>
            )}
            {start !== undefined && (
                <View style={[RowStyle, { gap: 8 }]}>
                    <Icon name="ClockIcon" size={16} />
                    <View style={{ flex: 1 }}>
                        <Design.Text
                            color="text-muted"
                            variant="text-sm/medium"
                        >
                            At {showTime(start)} it changes to {next ?? OwnLook}
                        </Design.Text>
                    </View>
                </View>
            )}
        </Card>
    )
}
