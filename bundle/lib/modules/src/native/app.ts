import { callNativeMethodSync } from '@duskcord/modules/native'

export function reloadApp() {
    callNativeMethodSync('duskcord.app.reload', [])
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        'duskcord.app.reload': [[], null]
    }
}
