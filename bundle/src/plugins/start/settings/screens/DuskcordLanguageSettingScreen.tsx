import { styles } from '@duskcord/components/_'
import Page from '@duskcord/components/Page'
import { ToastActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { Languages } from '@duskcord/utils/intl'
import { useChosenLanguage, useLanguage } from '@duskcord/utils/intl/react'
import { ScrollView } from 'react-native'
import { setLanguage } from '~/intl/store'
import { t } from '../messages'
import type { Language } from '@duskcord/utils/intl'

const { Stack, TableRadioGroup, TableRadioRow, Text } = Design

const ErrorIcon = lookupGeneratedIconComponent('CircleErrorIcon')

/** Stands for the language of Discord, as a language can't have an empty name. */
const SameAsDiscord = ''

export default function DuskcordLanguageSettingScreen() {
    // Renders again with the texts of the new language
    useLanguage()
    const chosen = useChosenLanguage()

    const choose = (value: string) => {
        setLanguage(value === SameAsDiscord ? null : (value as Language)).catch(
            e =>
                ToastActionCreators.open('DUSKCORD_LANGUAGE_ERROR', {
                    text: t.languageFailed(
                        e instanceof Error ? e.message : String(e),
                    ),
                    icon: ErrorIcon,
                }),
        )
    }

    return (
        <Page spacing={0}>
            <ScrollView style={styles.flex}>
                <Stack spacing={16} style={{ paddingBottom: 32 }}>
                    <TableRadioGroup
                        title={t.language}
                        value={chosen ?? SameAsDiscord}
                        onChange={choose}
                    >
                        <TableRadioRow
                            label={t.sameAsDiscord}
                            value={SameAsDiscord}
                        />
                        {Object.entries(Languages).map(([language, name]) => (
                            <TableRadioRow
                                key={language}
                                label={name}
                                value={language}
                            />
                        ))}
                    </TableRadioGroup>
                    <Text variant="text-sm/medium" color="text-muted">
                        {t.languageDescription}
                    </Text>
                </Stack>
            </ScrollView>
        </Page>
    )
}
