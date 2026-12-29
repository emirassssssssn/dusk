import { AppState } from 'react-native'
import { forgetDiscord } from './discord'
import {
    createModel,
    Defaults,
    forgetDurations,
    getPlayer,
    running,
    setRunning,
} from './model'
import { addProfileCards } from './profile'
import SettingsPage from './SettingsPage'
import { forgetSongs } from './sources'
import { forgetFiles } from './sources/file'
import type { Storage } from './model'

export default plugin<{ jsonStorage: Storage }>({
    jsonStorage: { load: true, default: Defaults },
    start(api) {
        const { cleanup, jsonStorage } = api

        // A page that opened before has changes that belong in the file first
        running.model?.flush()
        running.player?.dispose()
        running.player = undefined

        const model = createModel(jsonStorage)
        running.model = model
        const player = getPlayer()

        addProfileCards(api)
        setRunning(true)

        // A song doesn't go on while Discord is out of sight
        const appState = AppState.addEventListener('change', state => {
            if (state === 'active') return
            if (player.getState().status === 'loading') player.stop()
            else player.pause()
        })

        cleanup(() => {
            appState.remove()
            setRunning(false)
            player.dispose()
            model.flush()
            if (running.player === player) running.player = undefined
            if (running.model === model) running.model = undefined
            forgetSongs()
            forgetFiles()
            forgetDurations()
            forgetDiscord()
        })
    },
    SettingsComponent: SettingsPage,
})
