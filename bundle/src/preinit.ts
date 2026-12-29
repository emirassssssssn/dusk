import '@duskcord/modules/metro/patches'
// Before Discord's first module, as React Native's renderer reads its calls once
import '~/styles/early'
// Before Discord's first module too, as React's renderer looks for the hook of React DevTools only once
import '~/devtools/early'

import {
    onModuleFirstRequired,
    onModuleInitialized,
} from '@duskcord/modules/metro/subscriptions'
import { onError } from '~index'

const IndexModuleId = 0

onModuleFirstRequired(IndexModuleId, function onIndexRequired() {
    try {
        if (__BUILD_FLAG_LOG_PROMISE_REJECTIONS__)
            // @as-require
            import('./patches/log-promise-rejections')

        if (__DEV__)
            nativeLoggingHook(`\u001b[31m--- PREINIT STAGE ---\u001b[0m`, 1)

        // First, so fatal errors from here on are saved in the crash log
        // @as-require
        import('~/crashes/preinit')

        // Right after, so the console holds the logs of the whole start
        // @as-require
        import('~/console/preinit')

        // Initialize preinit libraries
        // @as-require
        import('@duskcord/react/preinit')
        // @as-require
        import('@duskcord/assets/preinit')
        // @as-require
        import('@duskcord/discord/preinit')

        // Before any text is shown
        // @as-require
        import('~/intl/preinit')

        // Before any module of Discord, as they read their colors once
        // @as-require
        import('~/themes/preinit')

        // Once the plugin system knows the boot, as recovery mode takes the style hook away
        // @as-require
        import('~/styles/preinit')

        onModuleInitialized(IndexModuleId, function onIndexInitialized() {
            if (__DEV__)
                nativeLoggingHook(`\u001b[31m--- INIT STAGE ---\u001b[0m`, 1)

            try {
                // @as-require
                import('./init')
            } catch (e) {
                onError(e)
            }
        })

        // Register internal plugin manifests before dependency resolution
        // @as-require
        import('~/plugins/manifests')

        // Run all preinit plugins
        // @as-require
        import('~/plugins/preinit')
        // @as-require
        import('@duskcord/plugins/preinit')
    } catch (e) {
        onError(e)
    }
})
