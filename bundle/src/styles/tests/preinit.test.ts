import { beforeEach, describe, expect, test, vi } from 'vitest'

const boot = vi.hoisted(() => ({
    isRecovery: false,
    install: vi.fn(),
    remove: vi.fn(),
}))

vi.mock('@duskcord/plugins/_', () => ({
    get isDefaultsOnlyBoot() {
        return boot.isRecovery
    },
}))
vi.mock('../fabric', () => ({
    installFabricHook: boot.install,
    removeFabricHook: boot.remove,
}))

const load = async () => {
    vi.resetModules()
    await import('../preinit')
}

beforeEach(() => {
    boot.isRecovery = false
    boot.install.mockReset()
    boot.remove.mockReset()
})

describe('the hook at the preinit stage', () => {
    test('recovery mode takes it away', async () => {
        boot.isRecovery = true
        await load()
        expect(boot.remove).toHaveBeenCalledOnce()
        expect(boot.install).not.toHaveBeenCalled()
    })

    test('a normal boot tries it again', async () => {
        await load()
        expect(boot.install).toHaveBeenCalledOnce()
        expect(boot.remove).not.toHaveBeenCalled()
    })

    test('an error stays inside', async () => {
        boot.install.mockImplementation(() => {
            throw new Error('broken')
        })
        await expect(load()).resolves.toBeUndefined()
    })
})
