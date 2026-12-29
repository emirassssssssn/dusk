import Page from '@duskcord/components/Page'
import { Design } from '@duskcord/discord/design'
import { useMemo } from 'react'
import { ScrollView } from 'react-native'
import { PreviewCard } from './DraftPreview'
import { Heights, readSettings } from './options'
import { parse } from './parse'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Storage } from './options'

const Sample = [
    '## Markdown Preview',
    '**Bold**, *italic*, __underline__, ~~strike~~ and ||spoiler||',
    '> A quote with `code` and a mention: @everyone',
    '- A list',
    '-# Small text',
].join('\n')

export default function Settings({
    api: { jsonStorage },
}: {
    api: PluginApi<{ jsonStorage: Storage }>
}) {
    const settings = readSettings(jsonStorage.use())
    const blocks = useMemo(() => parse(Sample), [])

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
                <Design.Stack spacing={24} style={{ paddingBottom: 48 }}>
                    <PreviewCard
                        blocks={blocks}
                        height={Heights[settings.height]}
                    />
                    <Design.TableRadioGroup<Storage['when']>
                        description="The preview is above the text box while you write. The X hides it until the message is sent."
                        onChange={when => jsonStorage.set({ when })}
                        title="When to show"
                        value={settings.when}
                    >
                        <Design.TableRadioRow
                            label="When the text has formatting"
                            subLabel="Such as bold, quotes, lists or code"
                            value="formatted"
                        />
                        <Design.TableRadioRow
                            label="Always"
                            subLabel="Also for plain text"
                            value="always"
                        />
                    </Design.TableRadioGroup>
                    <Design.TableRadioGroup<Storage['height']>
                        description="Longer messages scroll inside the preview."
                        onChange={height => jsonStorage.set({ height })}
                        title="Height"
                        value={settings.height}
                    >
                        <Design.TableRadioRow label="Small" value="small" />
                        <Design.TableRadioRow label="Medium" value="medium" />
                        <Design.TableRadioRow label="Large" value="large" />
                    </Design.TableRadioGroup>
                    <Design.Text color="text-muted" variant="text-sm/medium">
                        The preview is made on your phone from the text in the
                        box. Edits of sent messages get no preview.
                    </Design.Text>
                </Design.Stack>
            </ScrollView>
        </Page>
    )
}
