import { Design } from '@duskcord/discord/design'
import { StyleSheet, View } from 'react-native'
import { t } from '../messages'
import { ChangeGroups } from '../release'
import type { ChangeGroup, Changes } from '../release'

const { Stack, Text } = Design

const Labels: Record<ChangeGroup, () => string> = {
    new: () => t.groupNew,
    improved: () => t.groupImproved,
    fixed: () => t.groupFixed,
}

const Colors = {
    new: 'text-feedback-positive',
    improved: 'text-brand',
    fixed: 'text-feedback-warning',
} as const

/** The changes of a release, by group. */
export default function ChangeList({ changes }: { changes: Changes }) {
    return (
        <Stack spacing={12}>
            {ChangeGroups.map(group => {
                const items = changes[group]
                if (!items?.length) return null

                return (
                    <Stack key={group} spacing={6}>
                        <Text
                            variant="text-xs/semibold"
                            color={Colors[group]}
                            style={styles.label}
                        >
                            {Labels[group]()}
                        </Text>
                        {items.map(item => (
                            <View key={item} style={styles.item}>
                                <Text
                                    variant="text-sm/medium"
                                    color="text-muted"
                                >
                                    {'•'}
                                </Text>
                                <Text
                                    variant="text-sm/medium"
                                    color="text-default"
                                    style={styles.text}
                                >
                                    {item}
                                </Text>
                            </View>
                        ))}
                    </Stack>
                )
            })}
        </Stack>
    )
}

const styles = StyleSheet.create({
    label: {
        textAlign: 'left',
    },
    item: {
        flexDirection: 'row',
        gap: 8,
    },
    text: {
        flex: 1,
        textAlign: 'left',
    },
})
