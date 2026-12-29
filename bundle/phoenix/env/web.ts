/**
 * Parts of the web that React Native gives every script and the engine lacks: requests, text encoding, addresses and
 * base64.
 *
 * The app does the requests themselves. A request here carries only what the script gave it. Nothing of Discord's
 * own goes along, so no account and no cookie.
 */

import { callApp, callAppLater } from '../native/app'

// ---- Text and bytes ----

/** Text to UTF-8 bytes. A broken pair of surrogates becomes the replacement character. */
export function encodeUtf8(text: string): Uint8Array {
    const out = new Uint8Array(text.length * 3)
    let at = 0

    for (let i = 0; i < text.length; i++) {
        let code = text.charCodeAt(i)

        if (code >= 0xd800 && code < 0xdc00 && i + 1 < text.length) {
            const next = text.charCodeAt(i + 1)
            if (next >= 0xdc00 && next < 0xe000) {
                code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00)
                i++
            }
        }
        if (code >= 0xd800 && code < 0xe000) code = 0xfffd

        if (code < 0x80) out[at++] = code
        else if (code < 0x800) {
            out[at++] = 0xc0 | (code >> 6)
            out[at++] = 0x80 | (code & 63)
        } else if (code < 0x10000) {
            out[at++] = 0xe0 | (code >> 12)
            out[at++] = 0x80 | ((code >> 6) & 63)
            out[at++] = 0x80 | (code & 63)
        } else {
            out[at++] = 0xf0 | (code >> 18)
            out[at++] = 0x80 | ((code >> 12) & 63)
            out[at++] = 0x80 | ((code >> 6) & 63)
            out[at++] = 0x80 | (code & 63)
        }
    }

    return out.slice(0, at)
}

/** Code units are joined in pieces, as a call takes only so many arguments. */
const Piece = 4096

function join(units: number[], parts: string[]) {
    parts.push(String.fromCharCode.apply(null, units))
    units.length = 0
}

/** UTF-8 bytes to text. Bytes that are no UTF-8 become the replacement character. */
export function decodeUtf8(bytes: Uint8Array): string {
    const parts: string[] = []
    const units: number[] = []
    const { length } = bytes
    let i = 0

    // A byte order mark at the start is no text
    if (
        length >= 3 &&
        bytes[0] === 0xef &&
        bytes[1] === 0xbb &&
        bytes[2] === 0xbf
    )
        i = 3

    while (i < length) {
        const first = bytes[i++]!
        let code = 0xfffd

        if (first < 0x80) code = first
        else {
            const more =
                first >= 0xf0 ? 3 : first >= 0xe0 ? 2 : first >= 0xc0 ? 1 : -1
            if (more > 0 && i + more <= length) {
                let value = first & (0x3f >> more)
                let ok = true
                for (let k = 0; k < more; k++) {
                    const next = bytes[i + k]!
                    if ((next & 0xc0) !== 0x80) {
                        ok = false
                        break
                    }
                    value = (value << 6) | (next & 63)
                }
                if (ok) {
                    i += more
                    code = value
                }
            }
        }

        if (code >= 0x10000) {
            code -= 0x10000
            units.push(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff))
        } else units.push(code)

        if (units.length >= Piece) join(units, parts)
    }

    if (units.length) join(units, parts)
    return parts.join('')
}

const Alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const Values = new Int16Array(128).fill(-1)
for (let i = 0; i < Alphabet.length; i++) Values[Alphabet.charCodeAt(i)] = i
// The form for addresses uses these two instead
Values['-'.charCodeAt(0)] = 62
Values['_'.charCodeAt(0)] = 63

export function bytesToBase64(bytes: Uint8Array): string {
    const parts: string[] = []
    let piece = ''

    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i]!
        const b = bytes[i + 1]
        const c = bytes[i + 2]

        piece += Alphabet[a >> 2]! + Alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)]!
        piece +=
            b === undefined ? '=' : Alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)]!
        piece += c === undefined ? '=' : Alphabet[c & 63]!

        if (piece.length >= Piece) {
            parts.push(piece)
            piece = ''
        }
    }

    parts.push(piece)
    return parts.join('')
}

/** Returns nothing for a text that is no base64. Spaces and line breaks are skipped. */
export function base64ToBytes(text: string): Uint8Array | undefined {
    const out = new Uint8Array(Math.ceil((text.length * 3) / 4))
    let at = 0
    let bits = 0
    let count = 0

    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i)
        if (code === 61) break
        if (code === 32 || code === 10 || code === 13 || code === 9) continue

        const value = code < 128 ? Values[code]! : -1
        if (value < 0) return undefined

        bits = (bits << 6) | value
        count += 6
        if (count >= 8) {
            count -= 8
            out[at++] = (bits >> count) & 0xff
        }
    }

    return out.slice(0, at)
}

class TextEncoder {
    readonly encoding = 'utf-8'

    encode(text = ''): Uint8Array {
        return encodeUtf8(String(text))
    }
}

type Bytes = ArrayBuffer | ArrayBufferView

function viewOf(data: Bytes): Uint8Array {
    if (data instanceof Uint8Array) return data
    if (ArrayBuffer.isView(data))
        return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    return new Uint8Array(data)
}

class TextDecoder {
    readonly encoding = 'utf-8'

    constructor(label = 'utf-8') {
        if (!/^(utf-?8|unicode-1-1-utf-8)$/i.test(label))
            throw new RangeError(`The encoding "${label}" is not supported`)
    }

    decode(data?: Bytes): string {
        return data === undefined ? '' : decodeUtf8(viewOf(data))
    }
}

/** `btoa` and `atob` work on texts in which each character is one byte. */
function btoa(text: string): string {
    const source = String(text)
    const bytes = new Uint8Array(source.length)

    for (let i = 0; i < source.length; i++) {
        const code = source.charCodeAt(i)
        if (code > 255)
            throw new Error(
                'The text has characters outside of the Latin1 range',
            )
        bytes[i] = code
    }

    return bytesToBase64(bytes)
}

function atob(text: string): string {
    const bytes = base64ToBytes(String(text))
    if (!bytes) throw new Error('The text is not correctly encoded')

    const parts: string[] = []
    for (let i = 0; i < bytes.length; i += Piece)
        parts.push(
            String.fromCharCode.apply(
                null,
                bytes.subarray(i, i + Piece) as unknown as number[],
            ),
        )
    return parts.join('')
}

// ---- Addresses ----

type Pair = [name: string, value: string]

const decodePart = (text: string) => {
    try {
        return decodeURIComponent(text.replace(/\+/g, ' '))
    } catch {
        return text
    }
}

const encodePart = (text: string) =>
    encodeURIComponent(text).replace(/%20/g, '+')

class URLSearchParams {
    private pairs: Pair[] = []
    /** The address these belong to, which has to follow a change. */
    private changed?: (text: string) => void

    constructor(
        init?:
            | string
            | Record<string, unknown>
            | Iterable<[unknown, unknown]>
            | URLSearchParams,
    ) {
        if (init == null) return

        if (typeof init === 'string') {
            for (const part of init.replace(/^\?/, '').split('&')) {
                if (!part) continue
                const cut = part.indexOf('=')
                this.pairs.push(
                    cut < 0
                        ? [decodePart(part), '']
                        : [
                              decodePart(part.slice(0, cut)),
                              decodePart(part.slice(cut + 1)),
                          ],
                )
            }
        } else if (init instanceof URLSearchParams)
            this.pairs = init.pairs.map(pair => [...pair] as Pair)
        else if (
            typeof (init as Iterable<unknown>)[Symbol.iterator] === 'function'
        )
            for (const [name, value] of init as Iterable<[unknown, unknown]>)
                this.pairs.push([String(name), String(value)])
        else
            for (const name of Object.keys(init))
                this.pairs.push([
                    name,
                    String((init as Record<string, unknown>)[name]),
                ])
    }

    /** @internal */
    static bound(
        text: string,
        changed: (text: string) => void,
    ): URLSearchParams {
        const params = new URLSearchParams(text)
        params.changed = changed
        return params
    }

    private tell() {
        this.changed?.(this.toString())
    }

    get size() {
        return this.pairs.length
    }

    append(name: string, value: unknown) {
        this.pairs.push([String(name), String(value)])
        this.tell()
    }

    delete(name: string) {
        this.pairs = this.pairs.filter(pair => pair[0] !== name)
        this.tell()
    }

    get(name: string): string | null {
        return this.pairs.find(pair => pair[0] === name)?.[1] ?? null
    }

    getAll(name: string): string[] {
        return this.pairs.filter(pair => pair[0] === name).map(pair => pair[1])
    }

    has(name: string): boolean {
        return this.pairs.some(pair => pair[0] === name)
    }

    set(name: string, value: unknown) {
        const index = this.pairs.findIndex(pair => pair[0] === name)
        if (index < 0) this.pairs.push([String(name), String(value)])
        else {
            this.pairs[index] = [String(name), String(value)]
            this.pairs = this.pairs.filter(
                (pair, at) => at <= index || pair[0] !== name,
            )
        }
        this.tell()
    }

    sort() {
        this.pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        this.tell()
    }

    forEach(
        visit: (value: string, name: string, params: URLSearchParams) => void,
    ) {
        for (const [name, value] of [...this.pairs]) visit(value, name, this)
    }

    keys() {
        return this.pairs.map(pair => pair[0])[Symbol.iterator]()
    }

    values() {
        return this.pairs.map(pair => pair[1])[Symbol.iterator]()
    }

    entries() {
        return this.pairs.map(pair => [...pair] as Pair)[Symbol.iterator]()
    }

    [Symbol.iterator]() {
        return this.entries()
    }

    toString(): string {
        return this.pairs
            .map(([name, value]) => `${encodePart(name)}=${encodePart(value)}`)
            .join('&')
    }
}

//                  scheme                   user        password       host                   port      path     query     hash
const AddressForm =
    /^([a-z][a-z0-9+.-]*:)?(?:\/\/(?:([^:@/?#]*)(?::([^@/?#]*))?@)?(\[[^\]]*\]|[^:/?#]*)(?::(\d*))?)?([^?#]*)(\?[^#]*)?(#.*)?$/i

const DefaultPorts: Record<string, string> = {
    'http:': '80',
    'https:': '443',
    'ws:': '80',
    'wss:': '443',
    'ftp:': '21',
}

/** Takes `.` and `..` out of a path. */
function tidyPath(path: string): string {
    const out: string[] = []
    const parts = path.split('/')

    parts.forEach((part, index) => {
        if (part === '..') {
            if (out.length > 1) out.pop()
            if (index === parts.length - 1) out.push('')
        } else if (part === '.') {
            if (index === parts.length - 1) out.push('')
        } else out.push(part)
    })

    return out.join('/')
}

class URL {
    protocol = ''
    username = ''
    password = ''
    hostname = ''
    port = ''
    pathname = ''
    hash = ''
    private query = ''
    private params?: URLSearchParams

    constructor(address: string | URL, base?: string | URL) {
        const text = String(address).trim()
        const found = AddressForm.exec(text)
        if (!found) throw new TypeError(`Invalid URL: ${text}`)

        let [
            ,
            protocol,
            username,
            password,
            hostname,
            port,
            pathname,
            query,
            hash,
        ] = found
        const hasHost =
            /^[a-z][a-z0-9+.-]*:\/\//i.test(text) || text.startsWith('//')

        if (!protocol) {
            if (base === undefined) throw new TypeError(`Invalid URL: ${text}`)

            const from = base instanceof URL ? base : new URL(base)
            protocol = from.protocol

            if (!hasHost) {
                username = from.username
                password = from.password
                hostname = from.hostname
                port = from.port

                if (!pathname) {
                    pathname = from.pathname
                    query ??= from.search
                } else if (!pathname.startsWith('/'))
                    pathname = from.pathname.replace(/[^/]*$/, '') + pathname
            }
        }

        this.protocol = protocol.toLowerCase()
        this.username = username ?? ''
        this.password = password ?? ''
        this.hostname = (hostname ?? '').toLowerCase()
        this.port = port && port !== DefaultPorts[this.protocol] ? port : ''
        this.pathname =
            this.hostname || pathname?.startsWith('/')
                ? tidyPath(pathname || '/')
                : (pathname ?? '')
        this.query = query && query !== '?' ? query : ''
        this.hash = hash && hash !== '#' ? hash : ''
    }

    static canParse(address: string, base?: string): boolean {
        try {
            new URL(address, base)
            return true
        } catch {
            return false
        }
    }

    get search(): string {
        return this.query
    }

    set search(value: string) {
        this.query =
            value && value !== '?'
                ? value.startsWith('?')
                    ? value
                    : `?${value}`
                : ''
        this.params = undefined
    }

    get searchParams(): URLSearchParams {
        return (this.params ??= URLSearchParams.bound(this.query, text => {
            this.query = text ? `?${text}` : ''
        }))
    }

    get host(): string {
        return this.port ? `${this.hostname}:${this.port}` : this.hostname
    }

    set host(value: string) {
        const [hostname, port] = value.split(':')
        this.hostname = hostname ?? ''
        this.port = port ?? ''
    }

    get origin(): string {
        return this.hostname ? `${this.protocol}//${this.host}` : 'null'
    }

    get href(): string {
        const login = this.username
            ? `${this.username}${this.password ? `:${this.password}` : ''}@`
            : ''
        const start =
            this.hostname || this.protocol === 'file:'
                ? `${this.protocol}//${login}${this.host}`
                : this.protocol
        return `${start}${this.pathname}${this.query}${this.hash}`
    }

    toString(): string {
        return this.href
    }

    toJSON(): string {
        return this.href
    }
}

// ---- Stopping a request ----

type Listener = (event: { type: string; target: unknown }) => void

class AbortSignal {
    aborted = false
    reason: unknown = undefined
    onabort: Listener | null = null
    private listeners = new Set<Listener>()

    addEventListener(type: string, listener: Listener) {
        if (type === 'abort') this.listeners.add(listener)
    }

    removeEventListener(type: string, listener: Listener) {
        if (type === 'abort') this.listeners.delete(listener)
    }

    dispatchEvent(): boolean {
        return true
    }

    throwIfAborted() {
        if (this.aborted) throw this.reason
    }

    /** @internal */
    stop(reason: unknown) {
        if (this.aborted) return

        this.aborted = true
        this.reason = reason === undefined ? abortError() : reason

        const event = { type: 'abort', target: this }
        for (const listener of [this.onabort, ...this.listeners])
            try {
                listener?.(event)
            } catch {
                // One listener that fails must not keep the others from hearing it
            }
    }

    static abort(reason?: unknown): AbortSignal {
        const signal = new AbortSignal()
        signal.stop(reason)
        return signal
    }

    static timeout(ms: number): AbortSignal {
        const signal = new AbortSignal()
        setTimeout(
            () =>
                signal.stop(
                    namedError('TimeoutError', 'The operation timed out'),
                ),
            ms,
        )
        return signal
    }
}

class AbortController {
    readonly signal = new AbortSignal()

    abort(reason?: unknown) {
        this.signal.stop(reason)
    }
}

function namedError(name: string, message: string): Error {
    const error = new Error(message)
    error.name = name
    return error
}

const abortError = () => namedError('AbortError', 'The operation was aborted')

// ---- Requests ----

type HeadersInit =
    | Headers
    | Record<string, unknown>
    | Iterable<[unknown, unknown]>
    | null
    | undefined

class Headers {
    /** By the name in small letters. The value keeps the spelling of the name that was set first. */
    private map = new Map<string, Pair>()

    constructor(init?: HeadersInit) {
        if (init == null) return

        if (init instanceof Headers)
            init.forEach((value, name) => this.append(name, value))
        else if (
            typeof (init as Iterable<unknown>)[Symbol.iterator] === 'function'
        )
            for (const [name, value] of init as Iterable<[unknown, unknown]>)
                this.append(String(name), String(value))
        else
            for (const name of Object.keys(init))
                this.append(
                    name,
                    String((init as Record<string, unknown>)[name]),
                )
    }

    append(name: string, value: unknown) {
        const key = String(name).toLowerCase()
        const old = this.map.get(key)
        this.map.set(
            key,
            old
                ? [old[0], `${old[1]}, ${String(value)}`]
                : [String(name), String(value)],
        )
    }

    set(name: string, value: unknown) {
        this.map.set(String(name).toLowerCase(), [String(name), String(value)])
    }

    get(name: string): string | null {
        return this.map.get(String(name).toLowerCase())?.[1] ?? null
    }

    has(name: string): boolean {
        return this.map.has(String(name).toLowerCase())
    }

    delete(name: string) {
        this.map.delete(String(name).toLowerCase())
    }

    forEach(visit: (value: string, name: string, headers: Headers) => void) {
        for (const [key, [, value]] of [...this.map]) visit(value, key, this)
    }

    keys() {
        return [...this.map.keys()][Symbol.iterator]()
    }

    values() {
        return [...this.map.values()].map(pair => pair[1])[Symbol.iterator]()
    }

    entries() {
        return [...this.map]
            .map(([key, [, value]]) => [key, value] as Pair)
            [Symbol.iterator]()
    }

    [Symbol.iterator]() {
        return this.entries()
    }

    /** @internal With the names as they were written, for the request itself. */
    written(): Record<string, string> {
        const out: Record<string, string> = {}
        for (const [name, value] of this.map.values()) out[name] = value
        return out
    }
}

class Blob {
    readonly size: number
    readonly type: string
    /** @internal */
    readonly bytes: Uint8Array

    constructor(
        parts: Array<string | Bytes | Blob> = [],
        options: { type?: string } = {},
    ) {
        const pieces = parts.map(part =>
            typeof part === 'string'
                ? encodeUtf8(part)
                : part instanceof Blob
                  ? part.bytes
                  : viewOf(part),
        )
        const bytes = new Uint8Array(
            pieces.reduce((sum, piece) => sum + piece.length, 0),
        )
        let at = 0
        for (const piece of pieces) {
            bytes.set(piece, at)
            at += piece.length
        }

        this.bytes = bytes
        this.size = bytes.length
        this.type = options.type ?? ''
    }

    async text(): Promise<string> {
        return decodeUtf8(this.bytes)
    }

    async arrayBuffer(): Promise<ArrayBuffer> {
        return this.bytes.slice().buffer as ArrayBuffer
    }

    slice(start = 0, end = this.size, type = ''): Blob {
        return new Blob([this.bytes.slice(start, end)], { type })
    }
}

/** What the app answers to a request. A body that is text comes as text, any other one as base64. */
interface Answer {
    status?: number
    statusText?: string
    url?: string
    headers?: Record<string, string>
    text?: string
    base64?: string
    /** Why there is no answer, in words for a developer. */
    error?: string
    /** `timeout` when the server took too long. */
    kind?: string
}

class Response {
    readonly status: number
    readonly statusText: string
    readonly headers: Headers
    readonly url: string
    readonly redirected: boolean
    readonly type = 'basic'
    bodyUsed = false
    private content: string | Uint8Array

    constructor(
        body?: string | Bytes | Blob | null,
        init: {
            status?: number
            statusText?: string
            headers?: HeadersInit
            url?: string
        } = {},
    ) {
        this.content =
            body == null
                ? ''
                : typeof body === 'string'
                  ? body
                  : body instanceof Blob
                    ? body.bytes
                    : viewOf(body)
        this.status = init.status ?? 200
        this.statusText = init.statusText ?? ''
        this.headers = new Headers(init.headers)
        this.url = init.url ?? ''
        this.redirected = false
    }

    get ok(): boolean {
        return this.status >= 200 && this.status < 300
    }

    private take(): string | Uint8Array {
        if (this.bodyUsed) throw new TypeError('The body was already read')
        this.bodyUsed = true
        return this.content
    }

    async text(): Promise<string> {
        const content = this.take()
        return typeof content === 'string' ? content : decodeUtf8(content)
    }

    async json(): Promise<unknown> {
        return JSON.parse(await this.text())
    }

    async arrayBuffer(): Promise<ArrayBuffer> {
        const content = this.take()
        const bytes =
            typeof content === 'string' ? encodeUtf8(content) : content.slice()
        return bytes.buffer as ArrayBuffer
    }

    async blob(): Promise<Blob> {
        return new Blob([await this.arrayBuffer()], {
            type: this.headers.get('content-type') ?? '',
        })
    }

    clone(): Response {
        if (this.bodyUsed) throw new TypeError('The body was already read')
        return new Response(this.content, {
            status: this.status,
            statusText: this.statusText,
            headers: this.headers,
            url: this.url,
        })
    }

    static json(
        data: unknown,
        init: { status?: number; headers?: HeadersInit } = {},
    ): Response {
        const headers = new Headers(init.headers)
        if (!headers.has('content-type'))
            headers.set('content-type', 'application/json')
        return new Response(JSON.stringify(data), { ...init, headers })
    }

    static error(): Response {
        return new Response(null, { status: 0 })
    }
}

interface RequestInit {
    method?: string
    headers?: HeadersInit
    body?: unknown
    signal?: AbortSignal | null
    [name: string]: unknown
}

class Request {
    readonly url: string
    readonly method: string
    readonly headers: Headers
    readonly signal: AbortSignal | null
    /** @internal */
    readonly body: unknown

    constructor(input: string | URL | Request, init: RequestInit = {}) {
        const from = input instanceof Request ? input : undefined

        this.url = from ? from.url : String(input)
        this.method = String(init.method ?? from?.method ?? 'GET').toUpperCase()
        this.headers = new Headers(init.headers ?? from?.headers)
        this.signal = init.signal ?? from?.signal ?? null
        this.body = init.body ?? from?.body
    }
}

/** The body as the app takes it: a text, or bytes as base64. */
function bodyFields(
    body: unknown,
    headers: Headers,
): { text?: string; base64?: string } {
    if (body == null) return {}
    if (typeof body === 'string') return { text: body }

    if (body instanceof URLSearchParams) {
        if (!headers.has('content-type'))
            headers.set(
                'Content-Type',
                'application/x-www-form-urlencoded;charset=UTF-8',
            )
        return { text: body.toString() }
    }
    if (body instanceof Blob) {
        if (body.type && !headers.has('content-type'))
            headers.set('Content-Type', body.type)
        return { base64: bytesToBase64(body.bytes) }
    }
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body))
        return { base64: bytesToBase64(viewOf(body as Bytes)) }

    throw new TypeError('This kind of request body is not supported in Phoenix')
}

let nextRequest = 1

/** Sends a request through the app. Returns the answer and a function that stops the request. */
function send(request: Request): { answer: Promise<Answer>; stop(): void } {
    const address = request.url

    if (!/^https?:\/\//i.test(address))
        return {
            answer: Promise.resolve({
                error: `Only http and https addresses can be requested, not ${address.slice(0, 40)}`,
            }),
            stop() {},
        }

    const headers = new Headers(request.headers)
    let body: { text?: string; base64?: string }
    try {
        body = bodyFields(request.body, headers)
    } catch (error) {
        return { answer: Promise.reject(error), stop() {} }
    }

    const id = nextRequest++
    const answer = callAppLater<Answer>('fetch', {
        id,
        url: address,
        method: request.method,
        headers: headers.written(),
        ...body,
    })

    return {
        answer: answer.then(
            found => found ?? { error: 'The app gave no answer' },
        ),
        stop: () => void callApp('cancelFetch', id),
    }
}

function fetch(
    input: string | URL | Request,
    init?: RequestInit,
): Promise<Response> {
    return new Promise((resolve, reject) => {
        const request = new Request(input, init)
        const { signal } = request

        if (signal?.aborted) return reject(signal.reason ?? abortError())

        const { answer, stop } = send(request)
        let settled = false

        const onAbort = () => {
            if (settled) return
            settled = true
            stop()
            reject(signal?.reason ?? abortError())
        }
        signal?.addEventListener('abort', onAbort)

        answer.then(
            found => {
                if (settled) return
                settled = true
                signal?.removeEventListener('abort', onAbort)

                if (
                    found.error !== undefined ||
                    typeof found.status !== 'number'
                )
                    return reject(
                        new TypeError(
                            `Network request failed: ${found.error ?? 'no answer'}`,
                        ),
                    )

                const body =
                    found.text ??
                    (found.base64 === undefined
                        ? ''
                        : (base64ToBytes(found.base64) ?? ''))
                resolve(
                    new Response(body, {
                        status: found.status,
                        statusText: found.statusText,
                        headers: found.headers,
                        url: found.url ?? request.url,
                    }),
                )
            },
            error => {
                if (settled) return
                settled = true
                signal?.removeEventListener('abort', onAbort)
                reject(error)
            },
        )
    })
}

type Handler =
    | ((event: {
          type: string
          target: unknown
          loaded: number
          total: number
      }) => void)
    | null

/**
 * The older way to make a request. It covers requests with a text or bytes as their body.
 * React Native's own also sends a file by its address, which the app can't do here, so that fails like a lost
 * connection.
 */
class XMLHttpRequest {
    static readonly UNSENT = 0
    static readonly OPENED = 1
    static readonly HEADERS_RECEIVED = 2
    static readonly LOADING = 3
    static readonly DONE = 4

    readyState = 0
    status = 0
    statusText = ''
    responseType = ''
    response: unknown = null
    responseText = ''
    responseURL = ''
    timeout = 0
    withCredentials = false
    upload: { onprogress: Handler } = { onprogress: null }

    onload: Handler = null
    onerror: Handler = null
    onabort: Handler = null
    ontimeout: Handler = null
    onloadend: Handler = null
    onprogress: Handler = null
    onreadystatechange: Handler = null

    private method = 'GET'
    private address = ''
    private headers = new Headers()
    private answered?: Headers
    private stop?: () => void
    private timer?: ReturnType<typeof setTimeout>
    private done = false
    private listeners = new Map<string, Set<NonNullable<Handler>>>()

    addEventListener(type: string, listener: NonNullable<Handler>) {
        let set = this.listeners.get(type)
        if (!set) this.listeners.set(type, (set = new Set()))
        set.add(listener)
    }

    removeEventListener(type: string, listener: NonNullable<Handler>) {
        this.listeners.get(type)?.delete(listener)
    }

    private emit(type: string) {
        const event = { type, target: this, loaded: 0, total: 0 }
        const own = (this as unknown as Record<string, Handler>)[`on${type}`]

        for (const listener of [own, ...(this.listeners.get(type) ?? [])])
            try {
                listener?.call(this, event)
            } catch {
                // A listener that fails must not keep the request from ending
            }
    }

    private state(value: number) {
        this.readyState = value
        this.emit('readystatechange')
    }

    private finish(type: 'load' | 'error' | 'abort' | 'timeout') {
        if (this.done) return

        this.done = true
        if (this.timer !== undefined) clearTimeout(this.timer)
        this.state(4)
        this.emit(type)
        this.emit('loadend')
    }

    open(method: string, address: string | URL) {
        this.method = String(method).toUpperCase()
        this.address = String(address)
        this.headers = new Headers()
        this.done = false
        this.state(1)
    }

    setRequestHeader(name: string, value: string) {
        this.headers.append(name, value)
    }

    getResponseHeader(name: string): string | null {
        return this.answered?.get(name) ?? null
    }

    getAllResponseHeaders(): string {
        const lines: string[] = []
        this.answered?.forEach((value, name) => lines.push(`${name}: ${value}`))
        return lines.join('\r\n')
    }

    overrideMimeType() {}

    send(body?: unknown) {
        let sent: ReturnType<typeof send>
        try {
            sent = send(
                new Request(this.address, {
                    method: this.method,
                    headers: this.headers,
                    body,
                }),
            )
        } catch {
            return void setTimeout(() => this.finish('error'), 0)
        }

        this.stop = sent.stop
        if (this.timeout > 0)
            this.timer = setTimeout(() => {
                sent.stop()
                this.finish('timeout')
            }, this.timeout)

        sent.answer.then(
            found => {
                if (this.done) return
                if (
                    found.error !== undefined ||
                    typeof found.status !== 'number'
                )
                    return this.finish(
                        found.kind === 'timeout' ? 'timeout' : 'error',
                    )

                this.status = found.status
                this.statusText = found.statusText ?? ''
                this.responseURL = found.url ?? this.address
                this.answered = new Headers(found.headers)

                const bytes = () =>
                    found.text !== undefined
                        ? encodeUtf8(found.text)
                        : (found.base64 && base64ToBytes(found.base64)) ||
                          new Uint8Array(0)
                const text = () => found.text ?? decodeUtf8(bytes())

                try {
                    if (this.responseType === 'arraybuffer')
                        this.response = bytes().buffer
                    else if (this.responseType === 'blob')
                        this.response = new Blob([bytes()], {
                            type: this.answered.get('content-type') ?? '',
                        })
                    else if (this.responseType === 'json')
                        this.response = JSON.parse(text())
                    else this.response = this.responseText = text()
                } catch {
                    this.response = null
                }

                this.finish('load')
            },
            () => this.finish('error'),
        )
    }

    abort() {
        if (this.done || this.readyState === 0) return

        this.stop?.()
        this.finish('abort')
    }
}

/** Puts the parts above on the global object, each only where the engine has none of its own. */
export function installWeb(target: Record<string, unknown>) {
    const parts: Record<string, unknown> = {
        TextEncoder,
        TextDecoder,
        btoa,
        atob,
        URL,
        URLSearchParams,
        AbortController,
        AbortSignal,
        Headers,
        Request,
        Response,
        Blob,
        fetch,
        XMLHttpRequest,
    }

    for (const name in parts)
        if (target[name] === undefined) target[name] = parts[name]
}
