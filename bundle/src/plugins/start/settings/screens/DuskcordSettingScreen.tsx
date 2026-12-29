import { getAssetIdByName } from '@duskcord/assets'
import { styles } from '@duskcord/components/_'
import { Design } from '@duskcord/discord/design'
import { SettingListRenderer } from '@duskcord/discord/modules/settings/renderer'
import { useLanguage } from '@duskcord/utils/intl/react'
import {
    Image,
    Linking,
    Platform,
    ScrollView,
    StyleSheet,
    View,
} from 'react-native'
import DuskcordLogo from '~assets/DuskcordLogo'
import { Setting } from '../constants'
import { t } from '../messages'

const { Button, Card, Stack, Text } = Design

const isAndroid = Platform.OS === 'android'

export default function DuskcordSettingScreen() {
    useLanguage()

    return (
        <ScrollView style={{ flex: 1 }}>
            <Stack spacing={0}>
                <View style={{ padding: 16, paddingBottom: 0 }}>
                    <DuskcordCard />
                </View>
                <View>
                    <SettingListRenderer.SettingsList
                        node={{
                            type: 'list',
                            sections: [
                                {
                                    label: 'Duskcord',
                                    settings: [
                                        Setting.DuskcordUpdates,
                                        Setting.DuskcordVersion,
                                        Setting.LoaderVersion,
                                        Setting.DuskcordDiscord,
                                        Setting.DuskcordSourceRepository,
                                        Setting.DuskcordLicense,
                                    ],
                                },
                                // Both need a part of the Android loader
                                ...(isAndroid
                                    ? [
                                          {
                                              label: t.features,
                                              settings: [
                                                  Setting.DuskcordPluginCards,
                                                  Setting.DuskcordThemeCards,
                                                  Setting.DuskcordLeaveVoiceOnClose,
                                              ],
                                          },
                                      ]
                                    : []),
                                {
                                    label: t.versions,
                                    settings: [
                                        Setting.ReactVersion,
                                        Setting.ReactNativeVersion,
                                        Setting.HermesVersion,
                                    ],
                                },
                                {
                                    label: t.troubleshooting,
                                    // Only the Android loader saves crashes
                                    settings: isAndroid
                                        ? [
                                              Setting.DuskcordCrashLog,
                                              Setting.DuskcordTurnOffBrokenPlugins,
                                          ]
                                        : [
                                              Setting.DuskcordTurnOffBrokenPlugins,
                                          ],
                                },
                                {
                                    label: t.actions,
                                    settings: [
                                        Setting.DuskcordSetupGuide,
                                        Setting.Reload,
                                        Setting.DuskcordEnterRecoveryMode,
                                    ],
                                },
                                {
                                    label: t.developer,
                                    // Only the Android loader writes log files and links to a computer
                                    settings: isAndroid
                                        ? [
                                              Setting.DuskcordConsole,
                                              Setting.DuskcordInspector,
                                              Setting.DuskcordModules,
                                              Setting.DuskcordLink,
                                              Setting.DuskcordSaveLogs,
                                              Setting.DuskcordLogFiles,
                                              Setting.DuskcordDeveloperMode,
                                          ]
                                        : [
                                              Setting.DuskcordConsole,
                                              Setting.DuskcordInspector,
                                              Setting.DuskcordModules,
                                              Setting.DuskcordDeveloperMode,
                                          ],
                                },
                            ],
                        }}
                    />
                </View>
            </Stack>
        </ScrollView>
    )
}

const cardStyles = StyleSheet.create({
    background: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
    },
    illustration: {
        width: 96,
        height: 96,
    },
})

function DuskcordCard() {
    return (
        <Card
            style={{
                position: 'relative',
                padding: 0,
                overflow: 'hidden',
            }}
        >
            <View
                style={[
                    cardStyles.background,
                    {
                        opacity: 0.5,
                        experimental_backgroundImage:
                            'linear-gradient(166deg, rgba(201, 191, 230, 0.33), rgba(201, 191, 230, 0)), ' +
                            'linear-gradient(45deg, rgba(243, 195, 172, 0), rgba(243, 195, 172, 0.5))',
                    },
                ]}
            />
            <View style={{ padding: 16 }}>
                <Stack style={styles.grow} direction="horizontal" spacing={16}>
                    <Stack spacing={16} style={styles.flex}>
                        <Stack spacing={6} style={styles.flex}>
                            <Text
                                variant="heading-lg/semibold"
                                color="text-strong"
                            >
                                Duskcord
                            </Text>
                            <Text variant="text-md/medium">{t.tagline}</Text>
                        </Stack>
                        <Stack spacing={12} direction="horizontal">
                            <Button
                                size="sm"
                                icon={getAssetIdByName('Discord')}
                                text={t.discordServer}
                                variant="primary-overlay"
                                onPress={() => {
                                    Linking.openURL(
                                        __BUILD_DISCORD_SERVER_URL__,
                                    )
                                }}
                            />
                        </Stack>
                    </Stack>
                    <Image
                        source={DuskcordLogo}
                        style={cardStyles.illustration}
                    />
                </Stack>
            </View>
        </Card>
    )
}
