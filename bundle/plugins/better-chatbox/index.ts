import { install } from './install'
import { showInPhoenix } from './phoenix'
import SettingsPage from './SettingsPage'
import type { SavedSettings } from './store'

export default plugin<{ jsonStorage: SavedSettings }>({
    jsonStorage: { load: true, default: {} },
    start({ cleanup, jsonStorage, logger, styles }) {
        cleanup(install(jsonStorage, e => logger.error(e)))
        cleanup(showInPhoenix(jsonStorage, styles))
    },
    SettingsComponent: SettingsPage,
})
