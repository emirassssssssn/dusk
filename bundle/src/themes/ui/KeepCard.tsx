import { ReactNativeSafeAreaContext } from '@duskcord/externals/react-native-safe-area-context'
import { useMemo, useSyncExternalStore } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSecondsLeft } from '../../styles/countdown'
import { getUnkeptChange, themesStore } from '../store'
import { keep, undo } from './keep'
import { t } from './messages'

// This part sits next to the root of the app, where neither the colors nor the styles of a theme reach, and it has
// colors of its own. So a theme that hides the text can't hide the question that takes it back.

const Colors = {
    panel: '#232428',
    border: '#3f4147',
    text: '#f2f3f5',
    muted: '#b5bac1',
    accent: '#5865f2',
    onAccent: '#ffffff',
}

/** Space below the card, above the bar of the system. */
function getBottom() {
    try {
        const insets = ReactNativeSafeAreaContext.initialWindowMetrics?.insets
        if (insets) return insets.bottom + 16
    } catch {}
    return Platform.OS === 'android' ? 24 : 40
}

/** The question that keeps a theme, at the bottom of every screen while it counts down. */
export function KeepCard() {
    const state = useSyncExternalStore(
        themesStore.subscribe,
        themesStore.getState,
    )
    const bottom = useMemo(getBottom, [])
    const seconds = useSecondsLeft(state.revertAt)
    const change = getUnkeptChange(state)

    if (state.revertAt === null || !change) return null

    const name = state.active?.name ?? 'Discord'
    const [title, body] =
        change === 'settings'
            ? [t.keepSettings(name), t.keepSettingsBody(seconds)]
            : change === 'version'
              ? [t.keepVersion(name), t.keepVersionBody(seconds)]
              : [t.keepTheme(name), t.keepThemeBody(seconds)]

    return (
        <View
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, styles.layer]}
        >
            <View
                accessibilityLiveRegion="polite"
                style={[styles.card, { bottom }]}
            >
                <View style={styles.question}>
                    <Text style={styles.title}>{title}</Text>
                    <Text style={[styles.text, { color: Colors.muted }]}>
                        {body}
                    </Text>
                </View>
                <View style={styles.buttons}>
                    <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={undo}
                        style={styles.button}
                    >
                        <Text style={[styles.text, styles.strong]}>
                            {t.undo}
                        </Text>
                    </Pressable>
                    <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={keep}
                        style={[styles.button, styles.primary]}
                    >
                        <Text
                            style={[
                                styles.text,
                                styles.strong,
                                { color: Colors.onAccent },
                            ]}
                        >
                            {`${t.keep} (${seconds})`}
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
    card: {
        position: 'absolute',
        width: '92%',
        maxWidth: 420,
        gap: 12,
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.panel,
        elevation: 8,
    },
    question: {
        gap: 4,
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
    primary: {
        backgroundColor: Colors.accent,
    },
    title: {
        color: Colors.text,
        fontSize: 15,
        fontWeight: '700',
    },
    text: {
        color: Colors.text,
        fontSize: 13,
    },
    strong: {
        fontWeight: '600',
    },
})
