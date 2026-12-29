import { useSyncExternalStore } from 'react'
import { setSettingsHooks } from './store'

setSettingsHooks({
    useValue: (store, key) =>
        useSyncExternalStore(store.subscribe, () => store.get(key)),
    useValues: store => useSyncExternalStore(store.subscribe, store.getAll),
})
