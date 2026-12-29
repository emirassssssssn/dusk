/**
 * Duskcord's texts follow the language of Discord, or the one the user chose.
 *
 * Part of the app and not a plugin, as texts are shown before any plugin starts.
 */

import { getStore } from '@duskcord/discord/flux'
import { followDiscordLocale, loadLanguage } from './store'

loadLanguage()

// modules/user_settings/LocaleStore.tsx
getStore<{ locale?: string }>('LocaleStore', store => {
    const follow = () => {
        try {
            followDiscordLocale(store.locale)
        } catch (e) {
            console.error('Failed to read the language of Discord', e)
        }
    }

    follow()
    store.addChangeListener(follow)
})
