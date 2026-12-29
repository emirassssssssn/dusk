import {
    callNativeMethod,
    callNativeMethodSync,
} from '@duskcord/modules/native'

export function readFile(path: string) {
    return callNativeMethod('duskcord.fs.read', [path])
}

export function writeFile(path: string, data: string) {
    return callNativeMethod('duskcord.fs.write', [path, data])
}

export function exists(path: string) {
    return callNativeMethod('duskcord.fs.exists', [path])
}

export function rm(path: string) {
    return callNativeMethod('duskcord.fs.delete', [path])
}

export function existsSync(path: string) {
    return callNativeMethodSync('duskcord.fs.exists', [path])
}

export function readFileSync(path: string) {
    return callNativeMethodSync('duskcord.fs.read', [path])
}

export function writeFileSync(path: string, data: string) {
    return callNativeMethodSync('duskcord.fs.write', [path, data])
}

/**
 * Moves a file to another place inside the app's own files, such as a copy of a chosen file into a plugin's
 * storage. Makes the folders of the new place.
 *
 * @returns Whether the file moved.
 */
export function move(from: string, to: string) {
    return callNativeMethod('duskcord.fs.move', [from, to])
}

export function rmSync(path: string) {
    return callNativeMethodSync('duskcord.fs.delete', [path])
}

export function deleteFileSync(path: string) {
    return callNativeMethodSync('duskcord.fs.delete', [path])
}

export function getConstants() {
    return callNativeMethodSync('duskcord.fs.getConstants', [])
}

declare module '@duskcord/modules/native' {
    export interface NativeMethods {
        'duskcord.fs.getConstants': [
            [],
            {
                data: string
                files: string
                cache: string
            },
        ]
        'duskcord.fs.read': [[path: string], string]
        'duskcord.fs.write': [[path: string, data: string], void]
        'duskcord.fs.exists': [[path: string], boolean]
        'duskcord.fs.delete': [[path: string], boolean]
        'duskcord.fs.move': [[from: string, to: string], boolean]
    }
}
