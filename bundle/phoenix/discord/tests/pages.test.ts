import { createElement, useEffect, useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host', () => import('../../native/tests/host'))

import { phoenix } from '../../native/tests/host'
import { clear, settle, shown, tell, texts } from '../../native/tests/screen'
import { setLightTheme } from '../../native/theme'
import {
    closeAllPages,
    navigationOf,
    openPageWith,
    useIsFocused,
    useNavigation,
    useNavigationState,
    useRoute,
} from '../navigation'
import '../pages'

const text = (text: string) => createElement('text', { text })

beforeEach(() => {
    vi.useFakeTimers()
    clear()
})
afterEach(async () => {
    closeAllPages()
    await settle()
    vi.useRealTimers()
})

/** Opens a page that runs these hooks. */
async function open(use: () => void) {
    const page = { draws: 0, key: '' }
    page.key = openPageWith('test', () => {
        page.draws++
        use()
        return text('the page')
    })
    await settle()
    return page
}

/** A new function each time, as plugins write it. */
const bar = () => ({
    headerTitle: () => text('My title'),
    headerRight: () => text('a button'),
})

describe('a page that sets its bar', () => {
    it.each([
        [
            'in an effect of every draw',
            () => {
                const navigation = useNavigation()
                useEffect(() => navigation.setOptions(bar()))
            },
        ],
        [
            'in a layout effect of every draw',
            () => {
                const navigation = useNavigation()
                useLayoutEffect(() => navigation.setOptions(bar()))
            },
        ],
        ['while it is drawn', () => useNavigation().setOptions(bar())],
        [
            'for its route and the state of the navigation',
            () => {
                const navigation = useNavigation()
                const route = useRoute()
                const { routes } = useNavigationState(state => state)
                const isFocused = useIsFocused()
                useEffect(() => {
                    const isHere = isFocused && routes.includes(route)
                    navigation.setOptions(isHere ? bar() : {})
                }, [navigation, route, routes, isFocused])
            },
        ],
    ])('%s is drawn once', async (_when, use) => {
        const page = await open(use)
        expect(page.draws).toBe(1)
        expect(texts()).toEqual(['the page', 'My title', 'a button'])
    })

    it('shows its error if it fails after that', async () => {
        const page = await open(() => {
            const navigation = useNavigation()
            useLayoutEffect(() => navigation.setOptions(bar()))
            useEffect(() => {
                throw new Error('for the test')
            }, [])
        })
        expect(texts()).toEqual([
            'Error',
            'for the test',
            'My title',
            'a button',
        ])
        expect(page.draws).toBeLessThan(5)
    })
})

describe('a page', () => {
    it('is drawn again for other parameters', async () => {
        const seen: unknown[] = []
        const page = await open(() => void seen.push(useRoute().params))
        navigationOf(page.key).setParams({ tab: 2 })
        await settle()
        navigationOf(page.key).setParams({ name: 'a' })
        await settle()
        expect(seen).toEqual([undefined, { tab: 2 }, { tab: 2, name: 'a' }])
    })

    it('leaves as it is when the user closes it with something on it', async () => {
        const seen: unknown[] = []
        const key = openPageWith('test', () => {
            const navigation = useNavigation()
            const { params } = useRoute()
            seen.push(params)
            useLayoutEffect(
                () => navigation.setOptions({ title: 'Mine' }),
                [navigation],
            )
            const onPress = () => navigation.goBack()
            return createElement('text', { text: 'Done', onPress })
        })
        await settle()
        navigationOf(key).setParams({ tab: 2 })
        await settle()
        expect(texts()).toEqual(['Done', 'Mine'])

        phoenix.messages.length = 0
        const done = shown().find(({ props }) => props.text === 'Done')
        expect(tell(done!, 'press')).toBe(true)
        await settle()
        expect(phoenix.roots).toEqual([])
        const changes = phoenix.messages.flat().filter(([kind]) => kind === 'u')
        expect(changes).toEqual([])
        expect(seen).toEqual([undefined, { tab: 2 }])
    })

    it('is drawn again in another theme, as it can read colors', async () => {
        setLightTheme(false)
        const page = await open(() => {})
        setLightTheme(true)
        await settle()
        expect(page.draws).toBe(2)
    })
})
