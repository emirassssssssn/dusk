import { ReactNativeSafeAreaContext } from '@duskcord/externals/react-native-safe-area-context'
import {
    getRootLayers,
    resolveThemeColors,
    subscribeRootLayers,
} from '@duskcord/ui/_'
import { useMemo, useSyncExternalStore } from 'react'
import {
    Platform,
    Pressable,
    StatusBar,
    StyleSheet,
    Text,
    View,
} from 'react-native'
import { useSecondsLeft } from './countdown'
import { askToKeep, keep, undo } from './keep'
import { t } from './messages'
import { hasUnkeptStyles, stylesStore } from './store'

// This part sits next to the root of the app, outside of everything Discord sets up for its own screens, and the
// style engine leaves it alone. So it shows even when the rules hide the app.

const FallbackColors = {
    panel: '#242429',
    border: '#2d2d33',
    text: '#dfe0e2',
    muted: '#94959c',
    accent: '#5865f2',
    onAccent: '#ffffff',
}

const ColorTokens: Record<keyof typeof FallbackColors, string> = {
    panel: 'BACKGROUND_SURFACE_HIGH',
    border: 'BORDER_SUBTLE',
    text: 'TEXT_DEFAULT',
    muted: 'TEXT_MUTED',
    accent: 'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
    onAccent: 'CONTROL_PRIMARY_TEXT_DEFAULT',
}

/** Layer of the computer link's bar, which sits at the same place */
const LinkBarLayerId = 'duskcord-link'

/** Height of the computer link's bar and the space below it */
const LinkBarSpace = 40

function getTop() {
    try {
        const insets = ReactNativeSafeAreaContext.initialWindowMetrics?.insets
        if (insets) return insets.top + 4
    } catch {}
    return (
        (Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 50) + 4
    )
}

/** A bar at the top while styles show that the file lacks, and the question that keeps them. */
export function KeepBar() {
    const state = useSyncExternalStore(
        stylesStore.subscribe,
        stylesStore.getState,
    )
    // The same list until it changes, as React asks of a snapshot
    const layers = useSyncExternalStore(subscribeRootLayers, getRootLayers)
    const colors = useMemo(
        () => resolveThemeColors(ColorTokens, FallbackColors),
        [],
    )
    const baseTop = useMemo(getTop, [])
    const seconds = useSecondsLeft(state.revertAt)

    if (!hasUnkeptStyles(state)) return null

    const top =
        baseTop +
        (layers.some(layer => layer.id === LinkBarLayerId) ? LinkBarSpace : 0)
    const isAsking = state.revertAt !== null

    return (
        <View
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, styles.layer]}
        >
            <View
                accessibilityLiveRegion="polite"
                style={[
                    isAsking ? styles.card : styles.bar,
                    {
                        top,
                        backgroundColor: colors.panel,
                        borderColor: colors.border,
                    },
                ]}
            >
                {isAsking ? (
                    <View style={styles.question}>
                        <Text style={[styles.title, { color: colors.text }]}>
                            {t.keepTitle}
                        </Text>
                        <Text style={[styles.text, { color: colors.muted }]}>
                            {t.keepBody(seconds)}
                        </Text>
                    </View>
                ) : (
                    <Text
                        numberOfLines={1}
                        style={[
                            styles.text,
                            styles.label,
                            { color: colors.text },
                        ]}
                    >
                        {t.unkept}
                    </Text>
                )}
                <View style={styles.buttons}>
                    <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={undo}
                        style={styles.button}
                    >
                        <Text
                            style={[
                                styles.text,
                                styles.strong,
                                { color: colors.text },
                            ]}
                        >
                            {t.undo}
                        </Text>
                    </Pressable>
                    <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={isAsking ? keep : askToKeep}
                        style={[
                            styles.button,
                            { backgroundColor: colors.accent },
                        ]}
                    >
                        <Text
                            style={[
                                styles.text,
                                styles.strong,
                                { color: colors.onAccent },
                            ]}
                        >
                            {isAsking ? `${t.keep} (${seconds})` : t.keep}
                        </Text>
                    </Pressable>
                </View>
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
        maxWidth: '92%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingStart: 14,
        paddingEnd: 6,
        paddingVertical: 6,
        borderRadius: 18,
        borderWidth: 1,
        elevation: 8,
    },
    card: {
        position: 'absolute',
        width: '92%',
        maxWidth: 420,
        gap: 12,
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        elevation: 8,
    },
    question: {
        gap: 4,
    },
    label: {
        flexShrink: 1,
    },
    buttons: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: 8,
    },
    button: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 14,
    },
    title: {
        fontSize: 15,
        fontWeight: '700',
    },
    text: {
        fontSize: 13,
    },
    strong: {
        fontWeight: '600',
    },
})
