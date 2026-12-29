import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { ScrollView } from 'react-native'
import { ActionNames, chooseAction, OtherActions, OwnActions } from './actions'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Action, Storage } from './actions'

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Storage }>
}) {
    const settings = jsonStorage.use()

    const group = (
        title: string,
        description: string,
        actions: readonly Action[],
        key: keyof Storage,
    ) => (
        <Design.TableRadioGroup<Action>
            description={description}
            onChange={action => jsonStorage.set({ [key]: action })}
            title={title}
            value={chooseAction(settings, key === 'own')}
        >
            {actions.map(action => (
                <Design.TableRadioRow
                    key={action}
                    label={ActionNames[action].label}
                    subLabel={ActionNames[action].subLabel}
                    value={action}
                />
            ))}
        </Design.TableRadioGroup>
    )

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 48 }}>
                    {group(
                        'Your messages',
                        'A double tap on a message that you sent.',
                        OwnActions,
                        'own',
                    )}
                    {group(
                        'Other messages',
                        'A double tap on a message of someone else.',
                        OtherActions,
                        'others',
                    )}
                    <Design.Text color="text-muted" variant="text-sm/medium">
                        React follows Discord's own Double Tap to React setting
                        and its emoji. Messages that can't change, such as polls
                        and voice messages, stay as they are.
                    </Design.Text>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
