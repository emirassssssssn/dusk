import { callNativeMethodSync } from '@duskcord/modules/native'
import { DeviceEventEmitter } from 'react-native'
import type { LinkNative, NativeSnapshot } from './state'

/** The device event that tells JS to read the link. */
const ChangedEvent = 'duskcord.link.changed'

/** Calls of the Android loader's `LinkSupport.kt`. Sync, as each one only hands over or takes what waits. */
export const nativeLink: LinkNative = {
    connect: (address, code) =>
        callNativeMethodSync('duskcord.link.connect', [address, code]),
    relink: () => callNativeMethodSync('duskcord.link.relink', []),
    take: () => callNativeMethodSync('duskcord.link.take', []),
    send: texts => callNativeMethodSync('duskcord.link.send', [texts]),
    close() {
        callNativeMethodSync('duskcord.link.close', [])
    },
    listen(callback) {
        // Without the emitter, the link is read once a second
        if (typeof DeviceEventEmitter?.addListener !== 'function')
            return () => {}
        const subscription = DeviceEventEmitter.addListener(
            ChangedEvent,
            callback,
        )
        return () => subscription.remove()
    },
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        'duskcord.link.connect': [
            [address: string, code: string],
            string | null,
        ]
        'duskcord.link.relink': [[], boolean]
        'duskcord.link.take': [[], NativeSnapshot]
        'duskcord.link.send': [[texts: string[]], boolean]
        'duskcord.link.close': [[], boolean]
    }
}
