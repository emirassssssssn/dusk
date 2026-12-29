import { Design } from '@duskcord/discord/design'
import { Pressable, ScrollView, View } from 'react-native'
import { styles } from './_internal'
import { t } from './messages'
import Page from './Page'
import TableRowAssetIcon from './TableRowAssetIcon'
import type { ReactNode } from 'react'
import type { PageNavigation } from './Pages'

export interface ScreenProps {
    children?: ReactNode
    /** Title above the content. Shows with a back button for a page that {@link nav} can close. */
    title?: string
    /** Navigation of a page opened by `Pages`. Nothing for the first page, which has no way back. */
    nav?: PageNavigation
    /**
     * Space between the children.
     * @default 24
     */
    spacing?: number
}

/**
 * Frame of a page: padding at the sides, content that scrolls, and space below the last part.
 * Taps on buttons work while the keyboard is open.
 */
export default function Screen({
    children,
    title,
    nav,
    spacing = 24,
}: ScreenProps) {
    return (
        <Page spacing={16}>
            {!!title && (
                <View style={header}>
                    {nav && (
                        <Pressable
                            accessibilityLabel={t.back}
                            accessibilityRole="button"
                            hitSlop={12}
                            onPress={nav.back}
                        >
                            <TableRowAssetIcon name="ArrowLargeLeftIcon" />
                        </Pressable>
                    )}
                    <View style={styles.flex}>
                        <Design.Text
                            accessibilityRole="header"
                            color="text-strong"
                            lineClamp={1}
                            variant="heading-lg/bold"
                        >
                            {title}
                        </Design.Text>
                    </View>
                </View>
            )}
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.flex}>
                <Design.Stack spacing={spacing} style={content}>
                    {children}
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}

const header = { flexDirection: 'row', alignItems: 'center', gap: 12 } as const
const content = { paddingBottom: 48 } as const
