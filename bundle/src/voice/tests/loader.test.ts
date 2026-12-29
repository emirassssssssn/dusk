import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const read = (path: string) =>
    readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

const loader = '../../../../android/src/main/kotlin/app/duskcord/xposed/tweaks/'
const tweak = read(`${loader}VoiceSupport.kt`)
const bridge = read(`${loader}bridge/DuskcordBridgeSupport.kt`)
const bundle = read('../index.ts')

const first = (source: string, pattern: RegExp) => source.match(pattern)?.[1]

// The two sides are in two languages, so only their texts can be held together
describe('the loader and the bundle', () => {
    test('use the same name for the event of the swipe', () => {
        const sent = first(tweak, /const val TASK_REMOVED = "([^"]+)"/)
        const heard = first(bundle, /const TaskRemovedEvent = '([^']+)'/)

        expect(sent).toBe('duskcord.voice.taskRemoved')
        expect(heard).toBe(sent)
    })

    test('use the same name for the method of the switch', () => {
        const offered = first(tweak, /registerNativeMethod\("([^"]+)"\)/)

        expect(offered).toBe('duskcord.voice.setLeaveOnClose')
        expect(bundle).toContain(`callNativeMethod('${offered}'`)
    })

    test('send the swipe one way, with no answer to wait for', () => {
        expect(tweak).toContain('emitDeviceEvent(instance, TASK_REMOVED)')
        expect(tweak).not.toContain('callJSMethod')
        expect(bundle).toContain(
            'DeviceEventEmitter.addListener(TaskRemovedEvent,',
        )
        expect(bundle).not.toContain('registerJSMethod')
    })

    test('send it through the device events of React Native', () => {
        expect(
            first(bridge, /const val DEVICE_EVENT_MODULE_NAME = "([^"]+)"/),
        ).toBe('RCTDeviceEventEmitter')
        expect(bridge).toMatch(
            /callFn\.invoke\(instance, DEVICE_EVENT_MODULE_NAME, "emit", listOf\(name\)\.toNativeObject\(\)\)/,
        )
    })
})
