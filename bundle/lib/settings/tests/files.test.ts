import { beforeEach, describe, expect, test, vi } from 'vitest'
import { uriOfPath } from '../src/file'
import { moveChosenFile, releaseChosenFile } from '../src/files'
import type { ChosenFile } from '../src/file'

const Files = '/data/user/0/com.discord/files'
const Owner = `${Files}/duskcord/plugins/storage/default/a.b/files`
const Id = '1b4e28ba-2fa1-11d2-883f-0016d3cca427'

const fs = {
    files: Files as unknown,
    moves: [] as [from: string, to: string][],
    removed: [] as string[],
    move: true as boolean | Error,
    remove: true as boolean | Error,
}

vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => {
        if (fs.files instanceof Error) throw fs.files
        return { data: '/data/user/0/com.discord', files: fs.files, cache: '' }
    },
    move: async (from: string, to: string) => {
        fs.moves.push([from, to])
        if (fs.move instanceof Error) throw fs.move
        return fs.move
    },
    rm: async (path: string) => {
        fs.removed.push(path)
        if (fs.remove instanceof Error) throw fs.remove
        return fs.remove
    },
}))

beforeEach(() => {
    fs.files = Files
    fs.moves = []
    fs.removed = []
    fs.move = true
    fs.remove = true
})

const fileAt = (folder: string, name = 'my song.mp3'): ChosenFile => ({
    uri: uriOfPath(`${folder}/${Id}/${name}`),
    name,
    type: 'audio/mpeg',
    size: 42,
})

describe('moving a copy to its owner', () => {
    test('the copy keeps a folder of its own, and the empty folder of the chooser goes', async () => {
        const moved = await moveChosenFile(fileAt(Files), Owner)

        expect(fs.moves).toStrictEqual([
            [`${Files}/${Id}/my song.mp3`, `${Owner}/${Id}/my song.mp3`],
        ])
        expect(moved).toStrictEqual(fileAt(Owner))
        expect(moved.uri).toBe(`file://${Owner}/${Id}/my%20song.mp3`)
        await vi.waitFor(() =>
            expect(fs.removed).toStrictEqual([`${Files}/${Id}`]),
        )
    })

    test('a folder with a slash at its end is the same folder', async () => {
        expect(await moveChosenFile(fileAt(Files), `${Owner}/`)).toStrictEqual(
            fileAt(Owner),
        )
    })

    test('only a fresh copy of the chooser moves, and only inside the app', async () => {
        const moved = fileAt(Owner)
        expect(await moveChosenFile(moved, `${Files}/other`)).toBe(moved)

        const fresh = fileAt(Files)
        expect(await moveChosenFile(fresh, '/sdcard/Download')).toBe(fresh)
        expect(await moveChosenFile(fresh, Files)).toBe(fresh)

        const notACopy = { ...fresh, uri: `file://${Files}/duskcord/a.mp3` }
        expect(await moveChosenFile(notACopy, Owner)).toBe(notACopy)
        expect(fs.moves).toStrictEqual([])
    })

    test("the app's files with a slash at their end are the same", async () => {
        fs.files = `${Files}/`
        expect(await moveChosenFile(fileAt(Files), Owner)).toStrictEqual(
            fileAt(Owner),
        )
        expect(await releaseChosenFile(fileAt(Owner), Owner)).toBe(true)
    })

    test('a copy that cannot move stays where it is', async () => {
        const fresh = fileAt(Files)
        fs.move = false
        expect(await moveChosenFile(fresh, Owner)).toBe(fresh)
        fs.move = new Error('Unknown method')
        expect(await moveChosenFile(fresh, Owner)).toBe(fresh)
        expect(fs.removed).toStrictEqual([])

        // Without the app's own files, nothing can be checked
        fs.files = new Error('no')
        expect(await moveChosenFile(fresh, Owner)).toBe(fresh)
        fs.files = 'files'
        expect(await moveChosenFile(fresh, Owner)).toBe(fresh)
        expect(fs.moves).toHaveLength(2)
    })
})

describe('releasing a copy', () => {
    test('a copy where the chooser made it goes with its folder', async () => {
        expect(await releaseChosenFile(fileAt(Files))).toBe(true)
        expect(fs.removed).toStrictEqual([`${Files}/${Id}`])
    })

    test("a copy in its owner's folder goes when that folder is named", async () => {
        expect(await releaseChosenFile(fileAt(Owner), Owner)).toBe(true)
        expect(await releaseChosenFile(fileAt(Owner), `${Owner}/`)).toBe(true)
        expect(fs.removed).toStrictEqual([`${Owner}/${Id}`, `${Owner}/${Id}`])
    })

    test('no other file of the app goes', async () => {
        // A copy of someone else
        expect(await releaseChosenFile(fileAt(Owner))).toBe(false)
        expect(await releaseChosenFile(fileAt(Owner), `${Files}/x`)).toBe(false)
        // An owner outside the app
        expect(
            await releaseChosenFile(fileAt('/sdcard/files'), '/sdcard/files'),
        ).toBe(false)
        // No copy at all
        expect(
            await releaseChosenFile({
                ...fileAt(Files),
                uri: `file://${Files}/duskcord`,
            }),
        ).toBe(false)
        expect(fs.removed).toStrictEqual([])
    })

    test('a release that fails says so', async () => {
        fs.remove = new Error('no')
        expect(await releaseChosenFile(fileAt(Files))).toBe(false)
        fs.remove = false
        expect(await releaseChosenFile(fileAt(Files))).toBe(false)
        fs.files = new Error('no')
        expect(await releaseChosenFile(fileAt(Files))).toBe(false)
    })
})
