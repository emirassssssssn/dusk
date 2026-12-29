import { expect, test, vi } from 'vitest'
import type { GlobalHandler } from '../recorder'

const mocks = vi.hoisted(() => ({
    calls: [] as unknown[][],
    handler: undefined as GlobalHandler | undefined,
}))

vi.mock('@duskcord/modules/native', () => ({
    callNativeMethod: vi.fn(),
    callNativeMethodSync: (name: string, args: unknown[]) => {
        mocks.calls.push([name, ...args])
        return true
    },
}))

// The console reads the saved switch of the log file at an early crash, and there is none here
vi.mock('@duskcord/modules/native/fs', () => ({
    existsSync: () => false,
    readFileSync: vi.fn(),
}))

// The tests have no `~` paths
vi.mock('~/constants', () => ({
    FullVersion: '1.16.0-abc1234',
    BuildEnvironment: 'release',
}))

vi.mock('~/preferences/path', () => ({
    getPreferencesPath: () => '/data/files/duskcord/preferences.json',
}))

vi.mock('@duskcord/plugins/_', () => ({
    PluginStatus: { Starting: 16, Started: 32 },
    getInternalPluginMeta: (plugin: object) => plugin,
    isPluginInternal: ({ iflags }: { iflags: number }) => iflags === 1,
    pList: new Map(
        [
            { id: 'internal', iflags: 1, status: 32 },
            { id: 'emirassn.quick-delete', iflags: 0, status: 32 },
            { id: 'emirassn.starting', iflags: 0, status: 16 },
            { id: 'emirassn.stopped', iflags: 0, status: 0 },
        ].map(({ id, iflags, status }) => [
            id,
            // A version is its numbers at run time, not a text
            { iflags, status, manifest: { id, version: { nums: [1, 0, 0] } } },
        ]),
    ),
}))

test('records fatal errors with the running plugins', async () => {
    const previous = vi.fn()
    mocks.handler = previous
    Object.assign(globalThis, {
        ErrorUtils: {
            getGlobalHandler: () => mocks.handler,
            setGlobalHandler: (next: GlobalHandler) => {
                mocks.handler = next
            },
        },
    })

    await import('../preinit')
    const error = new TypeError('x is undefined')
    mocks.handler!(error, true)

    expect(mocks.calls).toEqual([
        [
            'duskcord.crashes.record',
            'TypeError',
            'x is undefined',
            expect.stringContaining('TypeError: x is undefined'),
            ['emirassn.quick-delete 1.0.0', 'emirassn.starting 1.0.0'],
        ],
    ])
    expect(previous).toHaveBeenCalledWith(error, true)
})
