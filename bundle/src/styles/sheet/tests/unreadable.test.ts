import { expect, test, vi } from 'vitest'

// A bug of the reader, such as one that runs out of stack
vi.mock('../parse', async importOriginal => ({
    ...(await importOriginal<typeof import('../parse')>()),
    parseSheet: () => {
        throw new RangeError('Maximum call stack size exceeded')
    },
}))

const { compileSheet } = await import('../compile')

test('a sheet that breaks the reader has no rules and one problem', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(compileSheet('A { margin: 1 }')).toStrictEqual({
        rules: [],
        errors: [{ code: 'unreadable', at: { line: 1, column: 1 }, args: [] }],
        ruleCount: 0,
    })
    expect(logged).toHaveBeenCalledOnce()
    logged.mockRestore()
})
