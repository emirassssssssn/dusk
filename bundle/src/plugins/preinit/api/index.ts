import { registerInternalPlugin } from '@duskcord/plugins/_'
import defer * as Commands from './commands'
import defer * as Discord from './discord'
import defer * as JsonStorage from './json-storage'
import manifest from './manifest.json'
import defer * as Menus from './menus'
import defer * as Settings from './settings'
import defer * as Styles from './styles'
import defer * as Ui from './ui'

registerInternalPlugin(manifest, {
    preInit(api) {
        JsonStorage.preInit(api)
    },
    init(api) {
        JsonStorage.init(api)
        Discord.init(api)

        // Each by itself: a part that fails is reported, and plugins still get the others
        for (const init of [
            () => Settings.init(api),
            () => Ui.init(api),
            () => Commands.init(api),
            () => Menus.init(api),
            () => Styles.init(api),
        ])
            try {
                init()
            } catch (e) {
                api.plugin.reportError(e)
            }
    },
})
