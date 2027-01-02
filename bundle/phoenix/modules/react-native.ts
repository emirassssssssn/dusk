import { define } from '../metro/table'
import { Animated, Easing } from '../native/animated'
import * as Apis from '../native/apis'
import * as Components from '../native/components'
import { resolveAssetSource } from './assets'

type Runnable = { run: (parameters: unknown) => void }

const runnables = new Map<string, Runnable>()

export const AppRegistry = {
    registerComponent(name: string, _provider: () => unknown) {
        runnables.set(name, { run() {} })
        return name
    },
    registerRunnable(name: string, run: Runnable['run']) {
        runnables.set(name, { run })
        return name
    },
    getAppKeys: () => [...runnables.keys()],
    /** Duskcord patches this to learn that the app starts, and runs its last stage then. */
    runApplication(name: string, parameters: unknown) {
        runnables.get(name)?.run(parameters)
    },
    unmountApplicationComponentAtRootTag() {},
    registerHeadlessTask() {},
}

const {
    ParentDirection: _direction,
    pressEvent: _event,
    directionOf: _directionOf,
    FlashList: _flashList,
    Image: BareImage,
    ...components
} = Components

/** React Native hangs a few functions on its image component. */
const Image = Object.assign(BareImage, {
    resolveAssetSource,
    getSize(_uri: string, success?: (width: number, height: number) => void) {
        success?.(0, 0)
    },
    prefetch: async () => true,
    queryCache: async () => ({}),
})

const { handleBackPress: _back, setAppState: _state, ...apis } = Apis

/** What the bundle and plugins get as `react-native`. */
export const ReactNative: Record<string, unknown> = {
    AppRegistry,
    ...components,
    Image,
    ...apis,
    Animated,
    Easing,
    VirtualizedSectionList: Components.SectionList,
    Modal: Components.View,
    DrawerLayoutAndroid: Components.View,
    requireNativeComponent: () => Components.View,
    NativeAppEventEmitter: Apis.DeviceEventEmitter,
}

export const ReactNativeModuleId = define('react-native', () => ReactNative)
