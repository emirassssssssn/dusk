import { onError } from '~index'

/**
 * Starts a part of Duskcord by itself.
 * A part that fails shows its error and is left out, and everything after it starts as always.
 */
function attempt(start: () => void) {
    try {
        start()
    } catch (e) {
        onError(e)
    }
}

// Initialize start libraries
// @as-require
import '@duskcord/discord/start'

attempt(() => {
    // @as-require
    import('@duskcord/ui/start')
})
attempt(() => {
    // @as-require
    import('@duskcord/commands/start')
})
attempt(() => {
    // @as-require
    import('@duskcord/menus/start')
})

// Always on, so before any plugin
// @as-require
import '~/badges'
// @as-require
import '~/themes/start'

attempt(() => {
    // @as-require
    import('~/themes/ui/start')
})
attempt(() => {
    // @as-require
    import('~/styles')
})

// @as-require
import '~/onboarding'

attempt(() => {
    // @as-require
    import('~/commands')
})
attempt(() => {
    // @as-require
    import('~/updates')
})
attempt(() => {
    // @as-require
    import('~/plugin-cards')
})
attempt(() => {
    // @as-require
    import('~/voice')
})
attempt(() => {
    // @as-require
    import('~/console')
})
attempt(() => {
    // @as-require
    import('~/link')
})

// Run all start plugins
// @as-require
import '~/plugins/start'
// @as-require
import '@duskcord/plugins/start'
