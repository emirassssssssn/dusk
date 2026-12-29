import { RootNavigationRef } from '@duskcord/discord/modules/main_tabs_v2'

/**
 * Opens a page of the settings from anywhere, also from a chat with the keyboard open.
 *
 * @param route The route name of the page.
 * @param params What the page gets in its route, such as the module to show.
 * @returns Whether the app could take the request.
 */
export function openSettingsPage(route: string, params?: object) {
    const navigation = RootNavigationRef.getRootNavigationRef()
    if (!navigation?.isReady()) return false

    // React Navigation hands the request up to the main navigator if the settings are already open
    navigation.navigate('settings', { screen: route, params })
    return true
}
