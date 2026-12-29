import { describe, expect, test, vi } from 'vitest'
import {
    addRootLayer,
    canShowRootLayers,
    getRootLayerIds,
    getRootLayers,
    removeRootLayer,
    setRootLayersInstalled,
    subscribeRootLayers,
} from '../src/layers/store'

const Part = () => null

describe('root layers', () => {
    test('can show once the root has the part that draws them', () => {
        expect(canShowRootLayers()).toBe(false)
        setRootLayersInstalled()
        expect(canShowRootLayers()).toBe(true)
    })

    test('draw in the order they came, and a layer added again goes on top', () => {
        const onError = vi.fn()
        addRootLayer('a', Part)
        addRootLayer('b', Part, onError)
        expect(getRootLayerIds()).toEqual(['a', 'b'])
        expect(getRootLayers()[1]).toEqual({
            id: 'b',
            Component: Part,
            onError,
        })

        addRootLayer('a', Part)
        expect(getRootLayerIds()).toEqual(['b', 'a'])

        removeRootLayer('a')
        removeRootLayer('b')
        expect(getRootLayerIds()).toEqual([])
    })

    test('tell listeners about each change, with a new list', () => {
        const listener = vi.fn()
        const broken = subscribeRootLayers(() => {
            throw new Error('no')
        })
        const stop = subscribeRootLayers(listener)
        const before = getRootLayers()

        addRootLayer('a', Part)
        expect(getRootLayers()).not.toBe(before)
        removeRootLayer('missing')
        removeRootLayer('a')
        expect(listener).toHaveBeenCalledTimes(2)

        stop()
        broken()
        addRootLayer('a', Part)
        removeRootLayer('a')
        expect(listener).toHaveBeenCalledTimes(2)
    })
})
