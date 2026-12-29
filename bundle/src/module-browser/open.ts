import { openSettingsPage } from '~/navigation'
import { RouteNames, Setting } from '~/plugins/start/settings/constants'

/** Opens the page of a module in the module browser. Returns whether the app could take the request. */
export const openModulePage = (id: number) =>
    openSettingsPage(RouteNames[Setting.DuskcordModule], { id })

/** Opens the module browser. */
export const openModuleBrowser = () =>
    openSettingsPage(RouteNames[Setting.DuskcordModules])
