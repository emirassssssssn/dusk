// Initialize init libraries
import '@duskcord/react/init'
import '@duskcord/json-storage/init'
import '@duskcord/settings/init'

import { onRunApplication } from '@duskcord/react/native'
import { onError } from '~index'

const unsub = onRunApplication(() => {
    unsub()

    try {
        // @as-require
        import('./start')
    } catch (e) {
        onError(e)
    }
})

// Run all init plugins
// @as-require
import '~/plugins/init'
// @as-require
import '@duskcord/plugins/init'
