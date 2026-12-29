import { beforeEach, describe, expect, test, vi } from 'vitest'
import { canChooseFiles, chooseFile } from '../src/choose'
import { DefaultMaxFileSize } from '../src/file'
import { field } from '../src/schema'
import type { ChosenFile } from '../src/file'

const Files = '/data/user/0/com.discord/files'
const Id = '1b4e28ba-2fa1-11d2-883f-0016d3cca427'

const picker = { pick: vi.fn(), keepLocalCopy: vi.fn() }
const modules = {
    turbo: picker as unknown,
    legacy: undefined as unknown,
}

vi.mock('react-native', () => ({
    TurboModuleRegistry: {
        get: (name: string) =>
            name === 'RNDocumentPicker' ? modules.turbo : null,
    },
    get NativeModules() {
        return { RNDocumentPicker: modules.legacy }
    },
}))

const moved = vi.fn(async (file: ChosenFile, directory: string) => ({
    ...file,
    uri: file.uri.replace(Files, directory),
}))
vi.mock('../src/files', () => ({
    moveChosenFile: (file: ChosenFile, directory: string) =>
        moved(file, directory),
}))

/** What the chooser gives for one file, as Discord's picker gives it. */
const picked = (extra: Record<string, unknown> = {}) => [
    {
        uri: 'content://com.android.providers.downloads/document/12',
        name: 'Cat photo.png',
        size: 2048,
        type: 'image/png',
        nativeType: 'image/png',
        error: null,
        isVirtual: false,
        ...extra,
    },
]

const copied = (name = 'Cat photo.png') => [
    {
        status: 'success',
        localUri: `file://${Files}/${Id}/${encodeURIComponent(name)}`,
        sourceUri: 'content://com.android.providers.downloads/document/12',
    },
]

const picture = field.file({ label: 'Picture', types: ['image/*'] })

beforeEach(() => {
    modules.turbo = picker
    modules.legacy = undefined
    picker.pick.mockReset().mockResolvedValue(picked())
    picker.keepLocalCopy.mockReset().mockResolvedValue(copied())
    moved.mockClear()
})

describe('the chooser', () => {
    test("is Discord's document picker, from either place", () => {
        expect(canChooseFiles()).toBe(true)
        modules.turbo = null
        expect(canChooseFiles()).toBe(false)
        modules.legacy = picker
        expect(canChooseFiles()).toBe(true)
    })

    test('needs a way to copy, too', async () => {
        modules.turbo = { pick: picker.pick }
        expect(canChooseFiles()).toBe(false)
        expect(await chooseFile(picture)).toStrictEqual({
            kind: 'problem',
            text: "This Discord version can't open the phone's files.",
        })
        expect(picker.pick).not.toHaveBeenCalled()
    })

    test('offers the kinds of the setting, or every kind', async () => {
        await chooseFile(picture)
        expect(picker.pick).toHaveBeenLastCalledWith({
            mode: 'import',
            type: ['image/*'],
            allowMultiSelection: false,
            allowVirtualFiles: false,
        })

        await chooseFile(field.file({ label: 'Any' }))
        expect(picker.pick).toHaveBeenLastCalledWith(
            expect.objectContaining({ type: ['*/*'] }),
        )
    })

    test('closed without a file gives nothing', async () => {
        picker.pick.mockRejectedValueOnce({
            code: 'OPERATION_CANCELED',
            message: 'user canceled the document picker',
        })
        expect(await chooseFile(picture)).toStrictEqual({ kind: 'none' })
        picker.pick.mockResolvedValueOnce([])
        expect(await chooseFile(picture)).toStrictEqual({ kind: 'none' })
        expect(picker.keepLocalCopy).not.toHaveBeenCalled()
    })

    test('says why it did not open', async () => {
        picker.pick.mockRejectedValueOnce({ code: 'ASYNC_OP_IN_PROGRESS' })
        expect(await chooseFile(picture)).toStrictEqual({
            kind: 'problem',
            text: 'The file chooser is already open.',
        })
        picker.pick.mockRejectedValueOnce(new Error('No activity'))
        expect(await chooseFile(picture)).toStrictEqual({
            kind: 'problem',
            text: "The phone couldn't open its file chooser.",
        })
    })

    test('opens once at a time', async () => {
        let answer!: (value: unknown) => void
        picker.pick.mockReturnValueOnce(
            new Promise(resolve => {
                answer = resolve
            }),
        )

        const first = chooseFile(picture)
        expect(await chooseFile(picture)).toMatchObject({
            kind: 'problem',
            text: 'The file chooser is already open.',
        })
        answer(picked())
        expect(await first).toMatchObject({ kind: 'file' })
        expect(await chooseFile(picture)).toMatchObject({ kind: 'file' })
    })
})

describe('a chosen file', () => {
    test('that the phone cannot read is refused', async () => {
        for (const extra of [
            { error: 'Permission denied' },
            { isVirtual: true },
            { uri: '' },
            { uri: null },
        ]) {
            picker.pick.mockResolvedValueOnce(picked(extra))
            expect(await chooseFile(picture)).toStrictEqual({
                kind: 'problem',
                text: "The phone couldn't read this file. Copy it to the phone itself, such as into Downloads, and choose it there.",
            })
        }
    })

    test('of another kind is refused, also when the phone does not say its kind', async () => {
        picker.pick.mockResolvedValueOnce(picked({ type: 'video/mp4' }))
        expect(await chooseFile(picture)).toStrictEqual({
            kind: 'problem',
            text: `"Cat photo.png" isn't a kind of file that this setting takes.`,
        })
        picker.pick.mockResolvedValueOnce(picked({ type: null }))
        expect(await chooseFile(picture)).toMatchObject({ kind: 'problem' })
        expect(picker.keepLocalCopy).not.toHaveBeenCalled()
    })

    test('without a size, or too big, is refused', async () => {
        for (const size of [null, -1, 1.5]) {
            picker.pick.mockResolvedValueOnce(picked({ size }))
            expect(await chooseFile(picture)).toMatchObject({
                kind: 'problem',
                text: expect.stringContaining("doesn't say how big"),
            })
        }

        picker.pick.mockResolvedValueOnce(picked({ size: 2048 }))
        expect(
            await chooseFile(
                field.file({
                    label: 'Small',
                    types: ['image/*'],
                    maxSize: 1024,
                }),
            ),
        ).toStrictEqual({
            kind: 'problem',
            text: '"Cat photo.png" has 2 KB. The most is 1 KB.',
        })

        picker.pick.mockResolvedValueOnce(
            picked({ size: DefaultMaxFileSize + 1 }),
        )
        expect(await chooseFile(picture)).toMatchObject({
            text: '"Cat photo.png" has 25 MB. The most is 25 MB.',
        })
        expect(picker.keepLocalCopy).not.toHaveBeenCalled()

        picker.pick.mockResolvedValueOnce(picked({ size: DefaultMaxFileSize }))
        expect(await chooseFile(picture)).toMatchObject({ kind: 'file' })
    })

    test("is copied into the app's own files, under a name that paths take", async () => {
        picker.pick.mockResolvedValueOnce(
            picked({ name: 'a/b:c\n.png', type: 'IMAGE/PNG' }),
        )
        picker.keepLocalCopy.mockResolvedValueOnce(copied('a_b_c.png'))

        expect(await chooseFile(picture)).toStrictEqual({
            kind: 'file',
            file: {
                uri: `file://${Files}/${Id}/a_b_c.png`,
                name: 'a/b:c.png',
                type: 'image/png',
                size: 2048,
            },
        })
        expect(picker.keepLocalCopy).toHaveBeenCalledWith({
            files: [
                {
                    uri: 'content://com.android.providers.downloads/document/12',
                    fileName: 'a_b_c.png',
                },
            ],
            destination: 'documentDirectory',
        })
        expect(moved).not.toHaveBeenCalled()
    })

    test('without a name gets one', async () => {
        picker.pick.mockResolvedValueOnce(picked({ name: '\n' }))
        picker.keepLocalCopy.mockResolvedValueOnce(copied('The file'))
        expect(await chooseFile(picture)).toMatchObject({
            file: { name: 'The file' },
        })
        expect(picker.keepLocalCopy).toHaveBeenCalledWith(
            expect.objectContaining({
                files: [expect.objectContaining({ fileName: 'The file' })],
            }),
        )
    })

    test("moves to its owner's folder", async () => {
        const owner = `${Files}/duskcord/plugins/storage/default/a.b/files`
        expect(await chooseFile(picture, owner)).toMatchObject({
            kind: 'file',
            file: { uri: `file://${owner}/${Id}/Cat%20photo.png` },
        })
        expect(moved).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Cat photo.png' }),
            owner,
        )
    })

    test('that could not be copied says so', async () => {
        const failed = {
            kind: 'problem',
            text: "The file couldn't be copied into the app.",
        }

        picker.keepLocalCopy.mockRejectedValueOnce(new Error('No space'))
        expect(await chooseFile(picture)).toStrictEqual(failed)
        picker.keepLocalCopy.mockResolvedValueOnce([
            { status: 'error', copyError: 'No space', sourceUri: 'x' },
        ])
        expect(await chooseFile(picture)).toStrictEqual(failed)
        // A copy somewhere other than where the chooser puts its copies
        picker.keepLocalCopy.mockResolvedValueOnce([
            { status: 'success', localUri: `file://${Files}/a.png` },
        ])
        expect(await chooseFile(picture)).toStrictEqual(failed)
        picker.keepLocalCopy.mockResolvedValueOnce(null)
        expect(await chooseFile(picture)).toStrictEqual(failed)
    })
})
