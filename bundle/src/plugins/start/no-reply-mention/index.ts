import { withProps } from '@duskcord/modules/finders/filters'
import { registerInternalPlugin } from '@duskcord/plugins/_'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import manifest from './manifest.json'

interface PendingReplyOptions {
    shouldMention?: boolean
}

registerInternalPlugin(manifest, {
    start({ cleanup }) {
        // modules/replies/PendingReplyActionCreators.tsx
        // Restored drafts go through createShallowPendingReply and keep their choice
        cleanup(
            lazyModule(
                withProps<{
                    createPendingReply(options: PendingReplyOptions): void
                    setPendingReplyShouldMention(
                        channelId: string,
                        shouldMention: boolean,
                    ): void
                }>('createPendingReply', 'setPendingReplyShouldMention'),
            ).before('createPendingReply', ([options]) => [
                { ...options, shouldMention: false },
            ]),
        )
    },
})
