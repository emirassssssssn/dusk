import { getAssetIdByName } from '@duskcord/assets'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { Stores } from '@duskcord/discord/flux'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Image, Pressable, ScrollView, View } from 'react-native'
import { Heights, readSettings } from './options'
import Rendered from './Preview'
import { isFormatted, parse } from './parse'
import type { PluginApi } from '@duskcord/plugins/types'
import type { ReactNode } from 'react'
import type { Storage } from './options'
import type { Block } from './parse'

interface DraftStore {
    getDraft(channelId: string, type: number): string
    addChangeListener(listener: () => void): void
    removeChangeListener(listener: () => void): void
}

/** Discord's kind of draft for a normal message. */
const ChannelMessage = 0

const getDraftStore = () => (Stores as { DraftStore?: DraftStore }).DraftStore

function subscribe(listener: () => void) {
    const store = getDraftStore()
    store?.addChangeListener(listener)
    return () => store?.removeChangeListener(listener)
}

/** Discord saves the text of the box as a draft while the user writes. */
export function useDraft(channelId: string | undefined): string {
    return useSyncExternalStore(subscribe, () => {
        if (!channelId) return ''
        try {
            return getDraftStore()?.getDraft(channelId, ChannelMessage) ?? ''
        } catch {
            return ''
        }
    })
}

const createStyles = () => {
    const colors: Record<string, any> = Tokens.default.colors ?? {}
    return Design.createStyles({
        card: {
            marginHorizontal: 12,
            marginBottom: 8,
            paddingHorizontal: 12,
            paddingTop: 8,
            paddingBottom: 12,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.BORDER_SUBTLE,
            backgroundColor: colors.CARD_BACKGROUND_DEFAULT,
            gap: 6,
        },
        header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
        icon: { width: 16, height: 16, tintColor: colors.TEXT_MUTED },
    })
}
let useStyles: ReturnType<typeof createStyles> | undefined

export function PreviewCard({
    blocks,
    height,
    onClose,
}: {
    blocks: Block[]
    height: number
    onClose?(): void
}) {
    useStyles ??= createStyles()
    const styles = useStyles()

    return (
        <View style={styles.card}>
            <View style={styles.header}>
                <Image
                    source={getAssetIdByName('EyeIcon', 'png')}
                    style={styles.icon}
                />
                <View style={{ flex: 1 }}>
                    <Design.Text color="text-muted" variant="text-xs/semibold">
                        PREVIEW
                    </Design.Text>
                </View>
                {onClose && (
                    <Pressable
                        accessibilityLabel="Hide the preview"
                        accessibilityRole="button"
                        hitSlop={12}
                        onPress={onClose}
                    >
                        <Image
                            source={getAssetIdByName('XSmallIcon', 'png')}
                            style={styles.icon}
                        />
                    </Pressable>
                )}
            </View>
            <ScrollView
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                style={{ maxHeight: height }}
            >
                <Rendered blocks={blocks} />
            </ScrollView>
        </View>
    )
}

/** Discord's bar for replies and edits, with the preview above it. */
export function DraftPreview({
    channelId,
    children,
    isEditing,
    storage,
}: {
    channelId: string | undefined
    children: ReactNode
    isEditing: boolean
    storage: PluginApi<{ jsonStorage: Storage }>['jsonStorage']
}) {
    const settings = readSettings(storage.use())
    const draft = useDraft(channelId)
    // Edits aren't saved as drafts, so the preview would show something else
    const text = isEditing ? '' : draft
    const isEmpty = !text.trim()
    const blocks = useMemo(() => (isEmpty ? [] : parse(text)), [text])

    // Hidden until this message is sent or gone
    const [isClosed, setClosed] = useState(false)
    useEffect(() => {
        if (isEmpty) setClosed(false)
    }, [isEmpty])

    const isShown =
        !isClosed &&
        blocks.length > 0 &&
        (settings.when === 'always' || blocks.some(isFormatted))

    return (
        <>
            {isShown && (
                <PreviewCard
                    blocks={blocks}
                    height={Heights[settings.height]}
                    onClose={() => setClosed(true)}
                />
            )}
            {children}
        </>
    )
}
