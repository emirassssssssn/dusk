import type { RouteNames } from './constants'

declare module '@duskcord/externals/react-navigation' {
    interface ReactNavigationParamList extends DuskcordSettingsParamList {}
}

type DuskcordSettingsParamList = {
    [K in (typeof RouteNames)[keyof typeof RouteNames]]: object
}
