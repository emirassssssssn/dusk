import { withProps } from '@duskcord/modules/finders/filters'
import { registerInternalPlugin } from '@duskcord/plugins/_'
import { noop } from '@duskcord/utils/callback'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import manifest from './manifest.json'

registerInternalPlugin(manifest, {
    start({ cleanup }) {
        // actions/TypingActionCreators.tsx
        cleanup(
            lazyModule(
                withProps<{
                    startTyping(channelId: string): void
                    stopTyping(channelId: string): void
                }>('startTyping', 'stopTyping'),
            ).instead('startTyping', noop),
        )
    },
})
