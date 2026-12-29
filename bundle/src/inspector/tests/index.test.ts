import { beforeEach, describe, expect, test, vi } from 'vitest'

const ui = vi.hoisted(() => ({
    canShow: true,
    layers: new Map<string, { onError?: (error: unknown) => void }>(),
    alerts: [] as { title: string; content: string }[],
    dismissed: 0,
}))

vi.mock('@duskcord/ui', () => ({
    showAlert: (alert: { title: string; content: string }) =>
        ui.alerts.push(alert),
}))

vi.mock('@duskcord/ui/_', () => ({
    canShowRootLayers: () => ui.canShow,
    addRootLayer(
        id: string,
        _component: unknown,
        onError?: (error: unknown) => void,
    ) {
        ui.layers.set(id, { onError })
    },
    removeRootLayer: (id: string) => void ui.layers.delete(id),
}))

vi.mock('react-native', () => ({
    Keyboard: {
        dismiss() {
            ui.dismissed++
        },
    },
}))

vi.mock('../InspectorLayer', () => ({ default: () => null }))

vi.mock('../messages', () => ({
    t: {
        inspector: 'Element inspector',
        needsArchitecture: 'needs the new architecture',
        needsRoot: 'needs the root',
    },
}))

const { openInspector, startInspector, stopInspector } = await import(
    '../index'
)
const {
    getInspectorMode,
    InspectorLayerId,
    setInspectorMode,
    subscribeInspector,
} = await import('../state')

const fabric = { findNodeAtPoint() {}, measure() {} }

beforeEach(() => {
    stopInspector()
    Object.assign(globalThis, { nativeFabricUIManager: fabric })
    ui.canShow = true
    ui.layers.clear()
    ui.alerts.length = 0
    ui.dismissed = 0
})

describe('startInspector', () => {
    test('needs the new architecture', () => {
        Reflect.deleteProperty(globalThis, 'nativeFabricUIManager')
        expect(startInspector()).toBe('architecture')
        expect(getInspectorMode()).toBe('off')
        expect(ui.layers.size).toBe(0)
    })

    test('needs the part next to the root', () => {
        ui.canShow = false
        expect(startInspector()).toBe('root')
        expect(getInspectorMode()).toBe('off')
    })

    test('starts picking with its layer, and adds the layer once', () => {
        expect(startInspector()).toBeNull()
        expect(getInspectorMode()).toBe('picking')
        expect([...ui.layers.keys()]).toEqual([InspectorLayerId])

        // A new pick from the panel keeps the layer
        setInspectorMode('panel')
        const layer = ui.layers.get(InspectorLayerId)
        expect(startInspector()).toBeNull()
        expect(getInspectorMode()).toBe('picking')
        expect(ui.layers.get(InspectorLayerId)).toBe(layer)
    })

    test('turns off when its layer breaks', () => {
        startInspector()
        ui.layers.get(InspectorLayerId)!.onError!(new Error('broke'))
        expect(getInspectorMode()).toBe('off')
    })
})

describe('openInspector', () => {
    test('closes the keyboard when it starts', () => {
        openInspector()
        expect(ui.dismissed).toBe(1)
        expect(ui.alerts).toEqual([])
    })

    test('says why it can not start', () => {
        Reflect.deleteProperty(globalThis, 'nativeFabricUIManager')
        openInspector()
        ui.canShow = false
        Object.assign(globalThis, { nativeFabricUIManager: fabric })
        openInspector()

        expect(ui.alerts).toEqual([
            {
                title: 'Element inspector',
                content: 'needs the new architecture',
            },
            { title: 'Element inspector', content: 'needs the root' },
        ])
        expect(ui.dismissed).toBe(0)
    })
})

describe('stopInspector', () => {
    test('turns off and takes its layer away', () => {
        startInspector()
        stopInspector()
        expect(getInspectorMode()).toBe('off')
        expect(ui.layers.size).toBe(0)
    })
})

describe('the mode', () => {
    test('tells listeners about each change, and only then', () => {
        const listener = vi.fn()
        const stop = subscribeInspector(listener)

        setInspectorMode('picking')
        setInspectorMode('picking')
        setInspectorMode('panel')
        expect(listener).toHaveBeenCalledTimes(2)

        stop()
        setInspectorMode('small')
        expect(listener).toHaveBeenCalledTimes(2)
    })

    test('a listener that throws does not stop the others', () => {
        const stopBroken = subscribeInspector(() => {
            throw new Error('no')
        })
        const listener = vi.fn()
        const stop = subscribeInspector(listener)

        setInspectorMode('panel')
        expect(listener).toHaveBeenCalledTimes(1)
        stopBroken()
        stop()
    })
})
