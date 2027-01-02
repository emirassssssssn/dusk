import { above, nameOf, note, screensOn, watch } from './views'

/**
 * Writes how Phoenix builds the parts of its screens to Duskcord's log, each once after a start.
 *
 * A plugin of the other client changes more than the chat: the list of servers, a profile, the details of a chat. To
 * give it a place there, Duskcord has to know how Phoenix's views hang together in that part, and only a phone can
 * tell. A note holds kinds of views and the names that Discord's code gives some of them, see `PhoenixScreens.note`.
 */

/** A part of Phoenix's screens: the name of a view in it, and how many views further out the note starts. */
interface Part {
    label: string
    name: string
    up: number
}

const Parts: readonly Part[] = [
    { label: 'servers', name: 'navigation.messages', up: 2 },
    { label: 'channels', name: 'channel-list', up: 1 },
    { label: 'chat-header', name: 'dm.header', up: 1 },
    { label: 'chat-details', name: 'channel.details', up: 0 },
    { label: 'profile', name: 'profile-scroll', up: 0 },
    { label: 'own-profile', name: 'you-scroll', up: 0 },
    { label: 'voice', name: 'voice-dock-over-keyboard', up: 0 },
    // The picture only stands in a row that also has the name of the author
    { label: 'message', name: 'message.avatar:*', up: 4 },
]

/** The name of the row around the parts of a message. */
const MessageRow = 'message-row'

/** Phoenix builds a part over several batches, so the note waits a moment. */
const WaitMs = 1500

function write(view: number, { label, up }: Part) {
    const path = above(view, up)
    const row = path.find(({ name }) => name === MessageRow)
    note((row ?? path.at(-1))?.id ?? view, label)
}

function follow(part: Part) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = watch({
        names: [part.name],
        changed(view, name, came) {
            if (!came || timer !== undefined) return

            timer = setTimeout(() => {
                timer = undefined
                // It left again, so the next one counts
                if (nameOf(view) !== name) return
                stop()
                write(view, part)
            }, WaitMs)
        },
    })
}

let started = false

/** Does nothing if scripts can't follow Phoenix's screens. */
export function startSurvey() {
    if (started || !screensOn()) return
    started = true

    for (const part of Parts) follow(part)
}
