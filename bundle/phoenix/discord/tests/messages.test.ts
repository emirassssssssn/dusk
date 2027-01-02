import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AlertWatcher } from '../overlays'

const app = vi.hoisted(() => ({
    calls: [] as Array<[string, ...unknown[]]>,
    watcher: undefined as AlertWatcher | undefined,
}))

vi.mock('../../native/app', () => ({
    callApp: (method: string, ...args: unknown[]) => {
        app.calls.push([method, ...args])
    },
}))
vi.mock('../../host', () => ({
    hostLog: vi.fn(),
    LogLevel: { Trace: 0, Info: 1, Warn: 2, Error: 3 },
}))
vi.mock('../../env/console', () => ({ describe: String }))
vi.mock('../overlays', () => ({
    watchAlerts: (watcher: AlertWatcher) => {
        app.watcher = watcher
    },
}))

import { MessageActions, outgoing, tellWants } from '../messages'

const sendOriginal = MessageActions.sendMessage
const editOriginal = MessageActions.editMessage

function fields(content: string, more: Record<string, unknown> = {}) {
    return {
        content,
        flags: 0,
        tts: false,
        nonce: '99',
        replyTo: null,
        stickers: 0,
        attachments: 0,
        ...more,
    }
}

/** The answers that the app got for the message with this number. */
const answers = (id: number) =>
    app.calls
        .filter(call => call[0] === 'discord.answer' && call[1] === id)
        .map(call => call[2])

const wants = () => app.calls.findLast(call => call[0] === 'discord.want')?.[1]

beforeEach(() => {
    vi.useFakeTimers()
    MessageActions.sendMessage = sendOriginal
    MessageActions.editMessage = editOriginal
    app.calls.length = 0
})

describe('what the app is told to hold', () => {
    it('asks for nothing but the events while no patch is there', () => {
        tellWants()

        expect(wants()).toEqual({
            sent: false,
            edits: false,
            events: true,
            loaded: true,
            channel: true,
            holds: [],
        })
    })

    it('asks for sent messages while a patch is on the function, and stops when the patch goes', () => {
        MessageActions.sendMessage = (...args) => sendOriginal(...args)
        expect(wants()).toEqual({
            sent: true,
            edits: false,
            events: true,
            loaded: true,
            channel: true,
            holds: [],
        })

        MessageActions.editMessage = (...args) => editOriginal(...args)
        expect(wants()).toEqual({
            sent: true,
            edits: true,
            events: true,
            loaded: true,
            channel: true,
            holds: [],
        })

        MessageActions.sendMessage = sendOriginal
        expect(wants()).toEqual({
            sent: false,
            edits: true,
            events: true,
            loaded: true,
            channel: true,
            holds: [],
        })
    })

    it('has both functions for a search by their names', () => {
        expect('sendMessage' in MessageActions).toBe(true)
        expect('editMessage' in MessageActions).toBe(true)
        expect(Object.keys(MessageActions)).toEqual([
            'sendMessage',
            'editMessage',
        ])
    })
})

describe('a message on its way out', () => {
    it('leaves as it came when nothing changes it', () => {
        outgoing(1, false, '123', null, fields('hello'))

        expect(answers(1)).toEqual([{ action: 'send' }])
    })

    it('leaves with the text of a patch', () => {
        MessageActions.sendMessage = (channel, message, ...rest) =>
            sendOriginal(
                channel,
                { ...message, content: `${message?.content}!` },
                ...rest,
            )

        outgoing(1, false, '123', null, fields('hello'))

        expect(answers(1)).toEqual([{ action: 'send', content: 'hello!' }])
    })

    it('gives a patch what Discord gives it: the channel, the message and the options', () => {
        const seen: unknown[][] = []
        MessageActions.sendMessage = (...args) => {
            seen.push(args)
            return sendOriginal(...args)
        }

        outgoing(1, false, '123', null, fields('hi', { replyTo: '55' }))

        expect(seen).toEqual([
            [
                '123',
                {
                    content: 'hi',
                    tts: false,
                    invalidEmojis: [],
                    validNonShortcutEmojis: [],
                },
                undefined,
                {
                    nonce: '99',
                    messageReference: { channel_id: '123', message_id: '55' },
                },
            ],
        ])
    })

    it("takes Discord's word for a quiet message off the text and sets the flag", () => {
        MessageActions.sendMessage = (channel, message, ...rest) =>
            sendOriginal(
                channel,
                { ...message, content: `@silent ${message?.content}` },
                ...rest,
            )

        outgoing(1, false, '123', null, fields('hello', { flags: 2 }))

        expect(answers(1)).toEqual([{ action: 'send', flags: 4098 }])
    })

    it('shows a quiet message with the word, and sends it loud when a patch takes the word away', () => {
        let seen = ''
        MessageActions.sendMessage = (channel, message, ...rest) => {
            seen = message?.content ?? ''
            return sendOriginal(channel, { content: 'hello' }, ...rest)
        }

        outgoing(1, false, '123', null, fields('hello', { flags: 4096 }))

        expect(seen).toBe('@silent hello')
        expect(answers(1)).toEqual([{ action: 'send', flags: 0 }])
    })

    it('keeps a message back when a patch returns without sending it', () => {
        MessageActions.sendMessage = () => undefined as never

        outgoing(1, false, '123', null, fields('hello'))

        expect(answers(1)).toEqual([{ action: 'keep' }])
    })

    it('lets a message go as it came when a patch throws', () => {
        MessageActions.sendMessage = () => {
            throw new Error('broken')
        }

        outgoing(1, false, '123', null, fields('hello'))

        expect(answers(1)).toEqual([{ action: 'send' }])
    })

    it('waits for a patch that works on the message, and finds the message again by its options', async () => {
        MessageActions.sendMessage = async (
            channel,
            _message,
            wait,
            options,
        ) => {
            await new Promise(resolve => setTimeout(resolve, 500))
            // A copy of the options, as a patch may make one
            return sendOriginal(channel, { content: 'late' }, wait, {
                ...(options as object),
            })
        }

        outgoing(1, false, '123', null, fields('hello'))
        expect(answers(1)).toEqual([{ action: 'wait' }])

        await vi.advanceTimersByTimeAsync(500)
        expect(answers(1)).toEqual([
            { action: 'wait' },
            { action: 'send', content: 'late' },
        ])
    })

    it('keeps a message back when the work of a patch ends without sending it', async () => {
        MessageActions.sendMessage = () => Promise.reject(new Error('no'))

        outgoing(1, false, '123', null, fields('hello'))
        await vi.advanceTimersByTimeAsync(0)

        expect(answers(1)).toEqual([{ action: 'wait' }, { action: 'keep' }])
    })

    it('waits for the answer to an alert that a patch opened', async () => {
        let send = () => Promise.resolve()
        MessageActions.sendMessage = (...args) => {
            send = () => sendOriginal(...args)
            app.watcher!.opened('ASK')
            return new Promise<void>(() => {})
        }

        outgoing(1, false, '123', null, fields('hello'))
        expect(answers(1)).toEqual([{ action: 'wait' }])

        // The button sends the message in its press, and the alert closes after it
        await send()
        app.watcher!.closed('ASK')
        await vi.advanceTimersByTimeAsync(1000)

        expect(answers(1)).toEqual([{ action: 'wait' }, { action: 'send' }])
    })

    it('keeps a message back when its alert closes without an answer that sends it', async () => {
        MessageActions.sendMessage = () => {
            app.watcher!.opened('ASK')
            return new Promise<void>(() => {})
        }

        outgoing(1, false, '123', null, fields('hello'))
        app.watcher!.closed('ASK')
        expect(answers(1)).toEqual([{ action: 'wait' }])

        await vi.advanceTimersByTimeAsync(300)
        expect(answers(1)).toEqual([{ action: 'wait' }, { action: 'keep' }])
    })

    it('ties an alert that opens after the patch returned to the one message that waits', async () => {
        MessageActions.sendMessage = async () => {
            await new Promise(resolve => setTimeout(resolve, 10))
            app.watcher!.opened('LATE')
            return new Promise<void>(() => {})
        }

        outgoing(1, false, '123', null, fields('hello'))
        await vi.advanceTimersByTimeAsync(10)
        app.watcher!.closed('LATE')
        await vi.advanceTimersByTimeAsync(300)

        expect(answers(1)).toEqual([{ action: 'wait' }, { action: 'keep' }])
    })

    it('answers each message once', async () => {
        const sends: Array<() => Promise<void>> = []
        MessageActions.sendMessage = (...args) => {
            sends.push(() => sendOriginal(...args))
            return sendOriginal(...args)
        }

        outgoing(1, false, '123', null, fields('hello'))
        // The message already left, and Duskcord can't send one by itself
        await expect(sends[0]!()).rejects.toThrow(/by itself/)

        expect(answers(1)).toEqual([{ action: 'send' }])
    })
})

describe('a message that nobody waits for', () => {
    it('fails, as Duskcord sends nothing by itself in Phoenix', async () => {
        await expect(
            MessageActions.sendMessage('123', { content: 'own' }, undefined, {
                nonce: '1',
            }),
        ).rejects.toThrow(/by itself/)
        await expect(
            MessageActions.editMessage('123', '456', { content: 'own' }),
        ).rejects.toThrow(/by itself/)

        expect(app.calls).toEqual([])
    })

    it("doesn't take the place of a message of the user that waits in the same channel", async () => {
        MessageActions.sendMessage = (...args) => {
            if (args[1]?.content === 'hello') {
                app.watcher!.opened('ASK')
                return new Promise<void>(() => {})
            }
            return sendOriginal(...args)
        }
        outgoing(1, false, '123', null, fields('hello'))

        await expect(
            MessageActions.sendMessage('123', { content: 'own' }, undefined, {
                nonce: 'other',
            }),
        ).rejects.toThrow(/by itself/)

        expect(answers(1)).toEqual([{ action: 'wait' }])
    })
})

describe('an edit', () => {
    it('leaves with the text of a patch', () => {
        MessageActions.editMessage = (channel, id, message) =>
            editOriginal(channel, id, { content: `${message?.content}?` })

        outgoing(2, true, '123', '456', fields('fixed'))

        expect(answers(2)).toEqual([{ action: 'send', content: 'fixed?' }])
    })

    it('goes through no patch of sent messages, and keeps its flags', () => {
        const send = vi.fn()
        MessageActions.sendMessage = send

        outgoing(2, true, '123', '456', fields('@silent fixed'))

        expect(send).not.toHaveBeenCalled()
        expect(answers(2)).toEqual([{ action: 'send' }])
    })

    it('is found again by its channel and its message after a patch worked on it', async () => {
        MessageActions.editMessage = async (channel, id) => {
            await new Promise(resolve => setTimeout(resolve, 5))
            return editOriginal(channel, id, { content: 'late' })
        }

        outgoing(2, true, '123', '456', fields('fixed'))
        await vi.advanceTimersByTimeAsync(5)

        expect(answers(2)).toEqual([
            { action: 'wait' },
            { action: 'send', content: 'late' },
        ])
    })
})
