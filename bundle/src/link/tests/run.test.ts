import { afterEach, describe, expect, test, vi } from 'vitest'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))
vi.mock('~/module-browser/values', () => import('../../module-browser/values'))

const { compile, runCode, RunTimeoutMs, TimeoutError } = await import('../run')

afterEach(() => {
    vi.useRealTimers()
})

describe('compile', () => {
    test('reads an expression, which gives its value', () => {
        expect(compile('1 + 1', [])()).toBe(2)
        expect(compile('{ a: 1 }', [])()).toEqual({ a: 1 })
        expect(compile('x * 2 // twice', ['x'])(21)).toBe(42)
    })

    test('reads statements, which give what they return', () => {
        expect(compile('const a = 2\nreturn a * 3', [])()).toBe(6)
        expect(compile('let a = 1; a++', [])()).toBeUndefined()
    })

    test('runs code with await in an async function', async () => {
        const fn = compile('await Promise.resolve(5)', [])
        const value = fn()
        expect(value).toBeInstanceOf(Promise)
        await expect(value).resolves.toBe(5)
        await expect(
            compile('const a = await Promise.resolve(2)\nreturn a + 1', [])(),
        ).resolves.toBe(3)
    })

    test('names the code in stacks', () => {
        const source = compile('1', []).toString()
        expect(source).toContain('//# sourceURL=Duskcord:Link')
    })

    test('throws a syntax error for broken code', () => {
        expect(() => compile('return (', [])).toThrow(SyntaxError)
    })
})

describe('runCode', () => {
    test('gives the value as text, with the time it took', async () => {
        const result = await runCode('duskcord.name + "!"', {
            duskcord: { name: 'Duskcord' },
        })
        expect(result).toEqual({
            ok: true,
            text: '"Duskcord!"',
            ms: expect.any(Number),
        })
    })

    test('waits for a promise of the code', async () => {
        expect(await runCode('Promise.resolve([1, 2])', {})).toMatchObject({
            ok: true,
            text: '[ 1, 2 ]',
        })
        expect(
            await runCode('await Promise.resolve("done")', {}),
        ).toMatchObject({ ok: true, text: '"done"' })
    })

    test('gives an error as text and never throws', async () => {
        const thrown = await runCode('throw new TypeError("bad")', {})
        expect(thrown.ok).toBe(false)
        expect(thrown.text).toContain('TypeError: bad')

        const rejected = await runCode('Promise.reject(new Error("no"))', {})
        expect(rejected.ok).toBe(false)
        expect(rejected.text).toContain('Error: no')

        const syntax = await runCode('return (', {})
        expect(syntax.ok).toBe(false)
        expect(syntax.text).toContain('SyntaxError')

        const value = await runCode('throw 42', {})
        expect(value).toMatchObject({ ok: false, text: 'Uncaught 42' })
    })

    test("stops waiting for a promise that doesn't settle", async () => {
        vi.useFakeTimers()
        const result = runCode('new Promise(() => {})', {}, 5000)
        await vi.advanceTimersByTimeAsync(5000)
        expect(await result).toMatchObject({
            ok: false,
            text: new TimeoutError(5000).message,
        })
        expect(RunTimeoutMs).toBe(30_000)
    })

    test('awaits only real promises', async () => {
        let isCalled = false
        function hook() {
            isCalled = true
        }
        const result = await runCode('({ then: hook })', { hook })
        expect(isCalled).toBe(false)
        expect(result).toMatchObject({
            ok: true,
            text: '{ then: [Function: hook] }',
        })
    })

    test('hides secrets in what goes back', async () => {
        const token = ['mfa', 'Abcdefghijklmnopqrstuvwxyz0123456789'].join('.')
        const result = await runCode('secret', { secret: token })
        expect(result.text).not.toContain(token)
        expect(result.text).toContain('[token]')
    })
})
