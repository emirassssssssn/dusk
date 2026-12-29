import Hint from '@duskcord/components/Hint'
import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import SettingsPage from '@duskcord/settings/Page'
import { showToast } from '@duskcord/ui'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useRoute } from '@react-navigation/native'
import { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { useStore } from 'zustand/react'
import { BuiltInThemes } from '~/themes/builtin'
import { areThemesShown, chooseTheme, themesStore } from '~/themes/store'
import { run } from '~/themes/ui/actions'
import { t } from '~/themes/ui/messages'
import { createThemeSettingsStore } from '~/themes/ui/settingsStore'
import { ThemePreview } from '~/themes/ui/ThemePreview'
import type {
    SettingsItem,
    SettingsSchema,
    SettingsStore,
} from '@duskcord/settings'
import type { ReactNode } from 'react'
import type { Theme, ThemeSetting } from '~/themes/types'
import type { ThemeValues } from '~/themes/ui/settingsStore'

const { Button, Stack } = Design

export interface ThemeSettingsParams {
    /** ID of the theme. */
    id?: string
}

/** The settings of the theme that is on, opened from the Themes page. No row leads to it. */
export default function DuskcordThemeSettingsSettingScreen() {
    useLanguage()
    const { id } = (useRoute().params ?? {}) as ThemeSettingsParams
    const { active, installed } = useStore(themesStore)

    const theme =
        active?.id === id
            ? active
            : [...BuiltInThemes, ...installed].find(other => other.id === id)

    if (!theme) return <Message text={t.gone} />
    if (!areThemesShown()) return <Message text={t.settingsInRecovery} />
    if (!theme.settings?.length) return <Message text={t.noSettings} />
    if (active?.id !== theme.id)
        return (
            <Message text={t.notOn(theme.name)}>
                <Button
                    text={t.turnOn}
                    variant="primary"
                    onPress={() => run(() => chooseTheme(theme))}
                />
            </Message>
        )

    return <ThemeSettings theme={theme} />
}

function ThemeSettings({ theme }: { theme: Theme }) {
    const settings = useMemo(
        () =>
            createThemeSettingsStore(theme, e =>
                showToast({
                    text: e instanceof Error ? e.message : String(e),
                    kind: 'danger',
                }),
            ),
        [theme],
    )
    const schema = useMemo(() => schemaOf(theme), [theme])

    return <SettingsPage schema={schema} settings={settings} />
}

/** The page of a theme: its preview, then its settings in their order. */
function schemaOf(theme: Theme): SettingsSchema {
    // The keys of settings start with a letter, so these can't be the key of one
    const schema: SettingsSchema = {
        '-preview': {
            kind: 'custom',
            render: (settings: SettingsStore<ThemeValues>) => (
                <LivePreview theme={theme} settings={settings} />
            ),
        },
        '-intro': { kind: 'note', text: () => t.settingsIntro },
    }
    for (const setting of theme.settings ?? [])
        schema[setting.id] = fieldOf(setting)
    return schema
}

function fieldOf(setting: ThemeSetting): SettingsItem {
    const { label, description } = setting
    switch (setting.type) {
        case 'color':
            return {
                kind: 'color',
                label,
                description,
                default: setting.default,
            }
        case 'number': {
            const unit = setting.unit ?? ''
            return {
                kind: 'slider',
                label,
                description,
                default: setting.default,
                min: setting.min,
                max: setting.max,
                step: setting.step,
                format: value => `${value}${unit}`,
            }
        }
        case 'toggle':
            return {
                kind: 'toggle',
                label,
                description,
                default: setting.default,
            }
        case 'select':
            return {
                kind: 'select',
                label,
                description,
                default: setting.default,
                options: setting.options.map(option => ({ ...option })),
            }
    }
}

/** The preview with the values as they are, drawn again as they change. */
function LivePreview({
    theme,
    settings,
}: {
    theme: Theme
    settings: SettingsStore<ThemeValues>
}) {
    const values = settings.useAll()
    return <ThemePreview theme={theme} values={values} height={160} />
}

function Message({ text, children }: { text: string; children?: ReactNode }) {
    return (
        <Page>
            <Stack spacing={16} style={styles.message}>
                <Hint>{text}</Hint>
                {children ? <View>{children}</View> : null}
            </Stack>
        </Page>
    )
}

const styles = StyleSheet.create({
    message: {
        paddingVertical: 16,
    },
})
