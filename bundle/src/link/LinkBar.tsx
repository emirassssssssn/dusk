import { ReactNativeSafeAreaContext } from '@duskcord/externals/react-native-safe-area-context'
import { resolveThemeColors } from '@duskcord/ui/_'
import { useMemo, useSyncExternalStore } from 'react'
import {
    Platform,
    Pressable,
    StatusBar,
    StyleSheet,
    Text,
    View,
} from 'react-native'
import { isDevToolsRunning, subscribeDevTools } from '~/devtools/session'
import { openSettingsPage } from '~/navigation'
import { RouteNames, Setting } from '~/plugins/start/settings/constants'
import { link } from './instance'
import { t } from './messages'
import { getLinkPlugins, subscribeLinkPlugins } from './plugins'

// This part sits next to the root of the app, outside of everything Discord sets up for its own screens.
// So it draws with plain React Native parts only, and reads the colors of the theme by hand.

const FallbackColors = {
    panel: '#242429',
    border: '#2d2d33',
    text: '#dfe0e2',
    danger: '#f23f43',
}

const ColorTokens: Record<keyof typeof FallbackColors, string> = {
    panel: 'BACKGROUND_SURFACE_HIGH',
    border: 'BORDER_SUBTLE',
    text: 'TEXT_DEFAULT',
    danger: 'TEXT_FEEDBACK_CRITICAL',
}

/** The same in every theme, so that a link stands out. */
const DotColors = { linked: '#23a55a', linking: '#f0b232' }

function getTop() {
    try {
        const insets = ReactNativeSafeAreaContext.initialWindowMetrics?.insets
        if (insets) return insets.top + 4
    } catch {}
    return (
        (Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 50) + 4
    )
}

/** What runs from the computer, after the name of the computer. */
export function describeFromComputer(devTools: boolean, plugins: number) {
    const parts = [
        devTools && t.devTools,
        plugins > 0 && t.pluginCount(plugins),
    ]
    return parts.filter(Boolean).join(', ')
}

/** A small bar at the top of every screen while the phone is linked to a computer, with a button that ends it. */
export function LinkBar() {
    const status = useSyncExternalStore(link.subscribe, link.getStatus)
    const devTools = useSyncExternalStore(subscribeDevTools, isDevToolsRunning)
    const plugins = useSyncExternalStore(subscribeLinkPlugins, getLinkPlugins)
    const colors = useMemo(
        () => resolveThemeColors(ColorTokens, FallbackColors),
        [],
    )
    const top = useMemo(getTop, [])

    if (
        status.state !== 'linked' &&
        status.state !== 'connecting' &&
        status.state !== 'checking'
    )
        return null

    const isLinked = status.state === 'linked'
    const running = isLinked ? describeFromComputer(devTools, plugins.size) : ''
    return (
        <View
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, styles.layer]}
        >
            <View
                style={[
                    styles.bar,
                    {
                        top,
                        backgroundColor: colors.panel,
                        borderColor: colors.border,
                    },
                ]}
            >
                <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                        openSettingsPage(RouteNames[Setting.DuskcordLink])
                    }
                    style={styles.label}
                >
                    <View
                        style={[
                            styles.dot,
                            {
                                backgroundColor: isLinked
                                    ? DotColors.linked
                                    : DotColors.linking,
                            },
                        ]}
                    />
                    <Text
                        numberOfLines={1}
                        style={[styles.text, { color: colors.text }]}
                    >
                        {isLinked ? t.linkedBar(status.computer) : t.linking}
                        {running ? ` · ${running}` : ''}
                    </Text>
                </Pressable>
                <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => link.disconnect()}
                >
                    <Text
                        style={[
                            styles.text,
                            styles.end,
                            { color: colors.danger },
                        ]}
                    >
                        {t.disconnect}
                    </Text>
                </Pressable>
            </View>
        </View>
    )
}

const styles = StyleSheet.create({
    layer: {
        alignItems: 'center',
    },
    bar: {
        position: 'absolute',
        maxWidth: '90%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16,
        borderWidth: 1,
        elevation: 6,
    },
    label: {
        flexShrink: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    dot: {
        width: 8,
        height: 8,
        borderRadius: 4,
    },
    text: {
        flexShrink: 1,
        fontSize: 13,
    },
    end: {
        fontWeight: '600',
    },
})
