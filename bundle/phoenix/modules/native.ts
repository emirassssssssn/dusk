import { appWindow } from '../native/app'

/**
 * Discord's own native modules, which React Native code reaches by name. Phoenix has none of them. The few that
 * Duskcord and plugins read are answered here with what the app knows.
 */

const modules = (
    globalThis as unknown as { nativeModuleProxy: Record<string, unknown> }
).nativeModuleProxy

modules.NativeClientInfoModule = {
    getConstants: () => ({
        Version: appWindow().discord,
        Build: appWindow().build,
        ReleaseChannel: 'stable',
        Manifest: 'phoenix',
        OTABuild: '',
        Identifier: 'com.discord',
        SentryDsn: '',
        DeviceVendorID: '',
    }),
}

const unavailable = (what: string) => async () => {
    throw new Error(`${what} is not available in Discord's Phoenix client`)
}

// Discord's file module writes into Discord's own folders. Duskcord has its own files, through its bridge.
modules.NativeFileModule = {
    getConstants: () => ({ CacheDirPath: '', DocumentsDirPath: '' }),
    writeFile: unavailable('Writing a file of Discord'),
    readFile: unavailable('Reading a file of Discord'),
    readAsset: unavailable('Reading an asset of Discord'),
    fileExists: async () => false,
    removeFile: async () => false,
    clearFolder: async () => false,
    getSize: async () => 0,
}

modules.NativeDeviceModule = {
    getConstants: () => ({
        isTablet: false,
        systemVersion: String(appWindow().sdk),
        deviceManufacturer: '',
        deviceBrand: '',
        deviceModel: '',
        device: '',
        maxCpuFreq: '',
        socName: '',
        ramSize: '',
        isGestureNavigationEnabled: true,
    }),
}

modules.NativeThemeModule = { updateTheme() {} }
modules.NativeCacheModule = {
    getItem: async () => null,
    setItem() {},
    removeItem() {},
    clear() {},
    refresh: async () => ({}),
}
