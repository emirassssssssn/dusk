import { describe, expect, test } from 'vitest'
import { RouteNames as PluginRouteNames } from '../../settings.plugins/constants'
import { RouteNames } from '../constants'

describe('The route names of the pages', () => {
    const names = [
        ...Object.values(RouteNames),
        ...Object.values(PluginRouteNames),
    ]

    // Discord's settings open their own page for a name that they have too, such as Language
    test('all start with Duskcord', () => {
        expect(names.filter(name => !name.startsWith('Duskcord'))).toEqual([])
    })

    test('are all different', () => {
        expect(new Set(names).size).toBe(names.length)
    })
})
