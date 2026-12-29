import { getModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'
import { insteadJSX } from '@duskcord/react/jsx-runtime'
import { DraftPreview } from './DraftPreview'
import { Defaults } from './options'
import Settings from './Settings'
import type { FC } from 'react'
import type { Storage } from './options'

/** What the plugin uses of the props of Discord's bar above the text box. */
interface ContextBarProps {
    channel?: { id: string }
    pendingEdit?: unknown
}

/** The bar for replies and edits, which is always there, even when empty. */
const ContextBarPath = 'modules/chat_input/native/ChatInputContextBar.tsx'

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: Defaults },
    start({ cleanup, jsonStorage }) {
        cleanup(
            getModuleWithImportedPath<{ default: FC<ContextBarProps> }>(
                ContextBarPath,
                ({ default: ContextBar }) => {
                    cleanup(
                        insteadJSX(ContextBar, ([type, props, key], jsx) =>
                            jsx(
                                DraftPreview,
                                {
                                    channelId: props?.channel?.id,
                                    isEditing: !!props?.pendingEdit,
                                    storage: jsonStorage,
                                    // The element of Discord, which JSX would put this component in front of again
                                    children: jsx(type, props),
                                },
                                key,
                            ),
                        ),
                    )
                },
            ),
        )
    },
    SettingsComponent: Settings,
})
