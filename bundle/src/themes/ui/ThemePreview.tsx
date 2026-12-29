import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { useStore } from 'zustand/react'
import { previewTheme, themesStore } from '../store'
import { t } from './messages'
import type { ReactNode } from 'react'
import type { DimensionValue, StyleProp, ViewStyle } from 'react-native'
import type { Theme } from '../types'

/** Colors that the preview draws with. */
const Names = [
    'BACKGROUND_BASE_LOWEST',
    'BACKGROUND_BASE_LOWER',
    'BACKGROUND_BASE_LOW',
    'BACKGROUND_SURFACE_HIGH',
    'BACKGROUND_MOD_SUBTLE',
    'TEXT_STRONG',
    'TEXT_DEFAULT',
    'TEXT_MUTED',
    'TEXT_LINK',
    'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
    'MENTION_BACKGROUND',
    'MENTION_FOREGROUND',
] as const

type PreviewColors = Record<(typeof Names)[number], string>

/** Discord's dark colors, for one that Discord doesn't have anymore. */
const Fallbacks: PreviewColors = {
    BACKGROUND_BASE_LOWEST: '#121214',
    BACKGROUND_BASE_LOWER: '#1a1a1e',
    BACKGROUND_BASE_LOW: '#1f1f23',
    BACKGROUND_SURFACE_HIGH: '#2b2b31',
    BACKGROUND_MOD_SUBTLE: '#ffffff14',
    TEXT_STRONG: '#fbfbfb',
    TEXT_DEFAULT: '#dbdee1',
    TEXT_MUTED: '#94959c',
    TEXT_LINK: '#00a8fc',
    CONTROL_PRIMARY_BACKGROUND_DEFAULT: '#5865f2',
    MENTION_BACKGROUND: '#5865f23d',
    MENTION_FOREGROUND: '#c9cdfb',
}

/** Colors of a theme, with the values of its settings, without showing it. Without values, those that show. */
export function usePreviewColors(
    theme: Theme,
    values?: Readonly<Record<string, unknown>>,
): PreviewColors {
    // A new object whenever they change, so the colors follow a setting that the user moves
    const shown = useStore(themesStore, state => state.values[theme.id])
    const given = values ?? shown
    return useMemo(() => {
        const colors = previewTheme(theme, Names, given)
        return Object.fromEntries(
            Names.map((name, at) => [name, colors[at] ?? Fallbacks[name]]),
        ) as PreviewColors
    }, [theme, given])
}

/** Height that the sizes inside are made for. */
const BaseHeight = 132

export interface ThemePreviewProps {
    theme: Theme
    /** Values of the theme's settings. Without them, those that show. */
    values?: Readonly<Record<string, unknown>>
    /** @default 132 */
    height?: number
    style?: StyleProp<ViewStyle>
}

/**
 * A small Discord drawn in the colors of a theme: servers, channels, two messages with a link and a mention, and the
 * text box. Only the colors show, as the styles of a theme can't apply to a drawing.
 */
export const ThemePreview = memo(function ThemePreview({
    theme,
    values,
    height = BaseHeight,
    style,
}: ThemePreviewProps) {
    const c = usePreviewColors(theme, values)
    const k = height / BaseHeight

    const bar = (color: string, width: DimensionValue, thick = 5) => (
        <View
            style={{
                width,
                height: thick * k,
                borderRadius: (thick * k) / 2,
                backgroundColor: color,
            }}
        />
    )

    const message = (
        avatar: string,
        nameWidth: DimensionValue,
        body: ReactNode,
    ) => (
        <View style={[styles.message, { gap: 6 * k }]}>
            <View
                style={{
                    width: 14 * k,
                    height: 14 * k,
                    borderRadius: 7 * k,
                    backgroundColor: avatar,
                }}
            />
            <View style={[styles.flex, { gap: 4 * k }]}>
                <View style={[styles.row, { gap: 4 * k }]}>
                    {bar(c.TEXT_STRONG, nameWidth)}
                    {bar(c.TEXT_MUTED, 14 * k, 4)}
                </View>
                {body}
            </View>
        </View>
    )

    return (
        <View
            accessible
            accessibilityLabel={t.preview(theme.name)}
            style={[
                styles.frame,
                {
                    height,
                    borderRadius: 10 * k,
                    backgroundColor: c.BACKGROUND_BASE_LOW,
                    borderColor: c.BACKGROUND_SURFACE_HIGH,
                },
                style,
            ]}
        >
            <View
                style={[
                    styles.rail,
                    {
                        width: 24 * k,
                        paddingVertical: 8 * k,
                        gap: 6 * k,
                        backgroundColor: c.BACKGROUND_BASE_LOWEST,
                    },
                ]}
            >
                <View
                    style={{
                        width: 14 * k,
                        height: 14 * k,
                        borderRadius: 5 * k,
                        backgroundColor: c.CONTROL_PRIMARY_BACKGROUND_DEFAULT,
                    }}
                />
                {[0, 1, 2].map(key => (
                    <View
                        key={key}
                        style={{
                            width: 14 * k,
                            height: 14 * k,
                            borderRadius: 7 * k,
                            backgroundColor: c.BACKGROUND_SURFACE_HIGH,
                        }}
                    />
                ))}
            </View>
            <View
                style={[
                    styles.channels,
                    {
                        padding: 8 * k,
                        gap: 7 * k,
                        backgroundColor: c.BACKGROUND_BASE_LOWER,
                    },
                ]}
            >
                {bar(c.TEXT_STRONG, '75%', 6)}
                <View
                    style={{
                        marginHorizontal: -4 * k,
                        paddingHorizontal: 4 * k,
                        paddingVertical: 4 * k,
                        borderRadius: 4 * k,
                        backgroundColor: c.BACKGROUND_MOD_SUBTLE,
                    }}
                >
                    {bar(c.TEXT_STRONG, '60%', 4)}
                </View>
                {bar(c.TEXT_MUTED, '55%', 4)}
                {bar(c.TEXT_MUTED, '70%', 4)}
                {bar(c.TEXT_MUTED, '45%', 4)}
            </View>
            <View style={[styles.chat, { padding: 8 * k, gap: 8 * k }]}>
                {message(
                    c.CONTROL_PRIMARY_BACKGROUND_DEFAULT,
                    '30%',
                    <>
                        {bar(c.TEXT_DEFAULT, '92%', 4)}
                        {bar(c.TEXT_LINK, '48%', 4)}
                    </>,
                )}
                {message(
                    c.TEXT_MUTED,
                    '22%',
                    <View
                        style={[
                            styles.row,
                            {
                                gap: 4 * k,
                                paddingVertical: 2 * k,
                            },
                        ]}
                    >
                        <View
                            style={{
                                paddingHorizontal: 3 * k,
                                paddingVertical: 2 * k,
                                borderRadius: 3 * k,
                                backgroundColor: c.MENTION_BACKGROUND,
                            }}
                        >
                            {bar(c.MENTION_FOREGROUND, 16 * k, 4)}
                        </View>
                        {bar(c.TEXT_DEFAULT, '50%', 4)}
                    </View>,
                )}
                <View style={styles.flex} />
                <View
                    style={[
                        styles.row,
                        styles.input,
                        {
                            height: 18 * k,
                            paddingHorizontal: 6 * k,
                            borderRadius: 9 * k,
                            backgroundColor: c.BACKGROUND_SURFACE_HIGH,
                        },
                    ]}
                >
                    {bar(c.TEXT_MUTED, '45%', 4)}
                    <View
                        style={{
                            width: 10 * k,
                            height: 10 * k,
                            borderRadius: 5 * k,
                            backgroundColor:
                                c.CONTROL_PRIMARY_BACKGROUND_DEFAULT,
                        }}
                    />
                </View>
            </View>
        </View>
    )
})

const styles = StyleSheet.create({
    frame: {
        flexDirection: 'row',
        overflow: 'hidden',
        borderWidth: 1,
    },
    rail: {
        alignItems: 'center',
    },
    channels: {
        width: '30%',
    },
    chat: {
        flex: 1,
    },
    message: {
        flexDirection: 'row',
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    input: {
        justifyContent: 'space-between',
    },
    flex: {
        flex: 1,
    },
})
