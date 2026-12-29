import { describe, expect, test } from 'vitest'
import {
    cleanFileName,
    coerceFile,
    copyFolderOf,
    formatFileSize,
    isSameFile,
    MaxCopyNameLength,
    MaxShownNameLength,
    matchesFileType,
    pathOfUri,
    safeFileName,
    uriOfPath,
} from '../src/file'

const Id = '1b4e28ba-2fa1-11d2-883f-0016d3cca427'
const Files = '/data/user/0/com.discord/files'
const copyUri = (name = 'song.mp3', folder = Files) =>
    uriOfPath(`${folder}/${Id}/${name}`)

describe('addresses of copies', () => {
    test('a path and its address go both ways, with letters escaped', () => {
        const path = `${Files}/${Id}/my song (1) %.mp3`
        const uri = uriOfPath(path)
        expect(uri).toBe(`file://${Files}/${Id}/my%20song%20(1)%20%25.mp3`)
        expect(pathOfUri(uri)).toBe(path)
    })

    test('only file addresses have a path', () => {
        expect(pathOfUri('content://media/1')).toBeUndefined()
        expect(pathOfUri('file://relative/a')).toBeUndefined()
        expect(pathOfUri('file:///a/%E0%A4%A')).toBeUndefined()
    })

    test('the folder of a copy is the one named by a UUID', () => {
        expect(copyFolderOf(copyUri())).toBe(`${Files}/${Id}`)
        expect(
            copyFolderOf(copyUri('a.png', `${Files}/duskcord/plugins/p/files`)),
        ).toBe(`${Files}/duskcord/plugins/p/files/${Id}`)
    })

    test('other files of the app are no copies', () => {
        for (const uri of [
            `file://${Files}/duskcord/settings.json`,
            `file://${Files}/not-a-uuid/a.mp3`,
            `file:///${Id}/a.mp3`,
            `file://${Files}/${Id.toUpperCase()}/a.mp3`,
            `file://${Files}/${Id}/`,
            `file://${Files}/${Id}/sub/a.mp3`,
            `file://${Files}/../${Id}/a.mp3`,
            `file://${Files}/${Id}/..`,
            `file://${Files}/${Id}/a.mp3?x=1`,
            `content://${Files}/${Id}/a.mp3`,
            `file://${Files}/${'x'.repeat(2100)}/${Id}/a.mp3`,
        ])
            expect(copyFolderOf(uri), uri).toBeUndefined()
    })

    test('an escaped slash in the name makes no deeper copy', () => {
        expect(copyFolderOf(`file://${Files}/${Id}/a%2Fb.mp3`)).toBeUndefined()
        expect(
            copyFolderOf(`file://${Files}/x/${Id}/..%2F..%2Fsettings.json`),
        ).toBeUndefined()
    })
})

describe('values of file settings', () => {
    const file = {
        uri: copyUri(),
        name: 'song.mp3',
        type: 'audio/mpeg',
        size: 42,
    }

    test('a copy with its facts, or no file', () => {
        expect(coerceFile(file)).toStrictEqual(file)
        expect(coerceFile(null)).toBeNull()
    })

    test('anything else is no value', () => {
        for (const value of [
            undefined,
            'song.mp3',
            [file],
            { ...file, uri: `file://${Files}/duskcord/a.mp3` },
            { ...file, uri: 42 },
            { ...file, size: -1 },
            { ...file, size: 1.5 },
            { ...file, size: Number.POSITIVE_INFINITY },
            { ...file, size: '42' },
        ])
            expect(coerceFile(value)).toBeUndefined()
    })

    test('names and kinds are cleaned, and a missing name comes from the address', () => {
        expect(
            coerceFile({
                ...file,
                name: '  a\nb\u0007.mp3 ',
                type: 'Audio/MPEG',
            }),
        ).toMatchObject({ name: 'ab.mp3', type: 'audio/mpeg' })
        expect(
            coerceFile({ ...file, name: '', type: 'not a kind' }),
        ).toMatchObject({
            name: 'song.mp3',
            type: '',
        })
        expect(
            coerceFile({ ...file, type: `audio/${'x'.repeat(100)}` }),
        ).toMatchObject({ type: '' })
        expect(
            coerceFile({ uri: copyUri('a%20b.png'), size: 1 }),
        ).toStrictEqual({
            uri: copyUri('a%20b.png'),
            name: 'a%20b.png',
            type: '',
            size: 1,
        })
    })

    test('the same file has the same facts', () => {
        expect(isSameFile(file, { ...file })).toBe(true)
        expect(isSameFile(file, { ...file, size: 43 })).toBe(false)
        expect(isSameFile(file, { ...file, name: 'x' })).toBe(false)
        expect(isSameFile(file, { ...file, type: 'audio/ogg' })).toBe(false)
        expect(
            isSameFile(file, { ...file, uri: copyUri('song.mp3', '/x') }),
        ).toBe(false)
        expect(isSameFile(file, null)).toBe(false)
        expect(isSameFile(null, null)).toBe(false)
    })
})

describe('names of files', () => {
    test('a shown name loses control letters and stays short', () => {
        expect(cleanFileName('\ta\u0000b\u007f ')).toBe('ab')
        expect([...cleanFileName('ğ'.repeat(200))]).toHaveLength(
            MaxShownNameLength,
        )
        // Letters of two halves stay whole
        expect(cleanFileName('😀'.repeat(200))).toBe(
            '😀'.repeat(MaxShownNameLength),
        )
    })

    test('a copy is named without letters that paths cannot take', () => {
        expect(safeFileName('a/b\\c:d*e?f"g<h>i|j.png')).toBe(
            'a_b_c_d_e_f_g_h_i_j.png',
        )
        expect(safeFileName('../../settings.json')).toBe('.._.._settings.json')
        expect(safeFileName('  .. ')).toBe('file')
        expect(safeFileName('...')).toBe('file')
        expect(safeFileName('')).toBe('file')
    })

    test('a long name keeps its ending', () => {
        const name = safeFileName(`${'şarkı '.repeat(30)}.flac`)
        expect([...name]).toHaveLength(MaxCopyNameLength)
        expect(name.endsWith('.flac')).toBe(true)
        // An ending that is too long to be one is cut like the rest
        expect([...safeFileName(`a.${'b'.repeat(100)}`)]).toHaveLength(
            MaxCopyNameLength,
        )
    })
})

describe('kinds of files', () => {
    test('no kinds take every file', () => {
        expect(matchesFileType(undefined, 'image/png')).toBe(true)
        expect(matchesFileType([], '')).toBe(true)
    })

    test('a group, an exact kind, or every kind', () => {
        expect(matchesFileType(['image/*'], 'image/png')).toBe(true)
        expect(matchesFileType(['image/*'], 'IMAGE/JPEG')).toBe(true)
        expect(matchesFileType(['image/*'], 'image/')).toBe(false)
        expect(matchesFileType(['image/*'], 'video/mp4')).toBe(false)
        expect(matchesFileType(['audio/mpeg', 'audio/ogg'], 'audio/ogg')).toBe(
            true,
        )
        expect(matchesFileType(['audio/mpeg'], 'audio/mpeg3')).toBe(false)
        expect(matchesFileType(['*/*'], 'text/plain')).toBe(true)
        expect(matchesFileType(['*'], 'text/plain')).toBe(true)
        expect(matchesFileType([' Image/* '], 'image/png')).toBe(true)
    })

    test('a file without a kind counts only where every kind does', () => {
        expect(matchesFileType(['image/*'], '')).toBe(false)
        expect(matchesFileType(['image/*', '*/*'], '')).toBe(true)
    })
})

describe('sizes of files', () => {
    test('bytes, kilobytes, megabytes and gigabytes', () => {
        expect(formatFileSize(0)).toBe('0 B')
        expect(formatFileSize(1023)).toBe('1023 B')
        expect(formatFileSize(1024)).toBe('1 KB')
        expect(formatFileSize(1536)).toBe('1.5 KB')
        expect(formatFileSize(340 * 1024)).toBe('340 KB')
        // From a hundred on, a tenth says nothing
        expect(formatFileSize(150.55 * 1024)).toBe('151 KB')
        expect(formatFileSize(25 * 1024 * 1024)).toBe('25 MB')
        expect(formatFileSize(3.25 * 1024 ** 3)).toBe('3.3 GB')
    })

    test('a size that rounds up to the next unit shows in it', () => {
        expect(formatFileSize(1024 * 1024 - 1)).toBe('1 MB')
        expect(formatFileSize(99.96 * 1024)).toBe('100 KB')
    })

    test('no size is smaller than nothing', () => {
        expect(formatFileSize(-5)).toBe('0 B')
    })

    test('the mark of the language between whole and fraction', () => {
        expect(formatFileSize(1536, ',')).toBe('1,5 KB')
    })
})
