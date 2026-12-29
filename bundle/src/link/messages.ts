import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // Row of the Duskcord page, and the command
    link: 'Computer link',
    linkDescription: 'See the console on a computer, and run code from it',
    linkCommand: 'Opens the computer link',

    intro: 'Lets a computer on your network see the console and run code in Discord, while you write a plugin.',
    stepRun:
        "On the computer, run deno run link in the bundle folder of Duskcord's source.",
    stepType: 'Type the address and the code that it shows.',
    stepUse:
        "Type code on the computer. It runs here, and the console's lines show there.",
    warning:
        'While it is linked, the computer can run any code in Discord: it can read your messages and act as you. Link only your own computer.',

    address: 'Address of the computer',
    code: 'Code',
    connect: 'Link',
    disconnect: 'Disconnect',
    cancel: 'Cancel',
    relink: 'Link again',

    confirmTitle: 'Let this computer control Discord?',
    confirmBody: (address: string) =>
        `The computer at ${address} can run any code in Discord while it is linked. It can read your messages and act as you. If someone asked you to do this, don't: they want your account.`,

    status: 'Status',
    idle: 'Not linked',
    connecting: (address: string) => `Connecting to ${address}...`,
    checking: 'Checking the code...',
    linked: (computer: string, address: string) =>
        `Linked to ${computer} (${address})`,
    since: (time: string) => `Since ${time}`,
    runs: (count: number) => `Code run: ${count}`,
    ended: 'The link ended.',
    endedByYou: 'You ended the link.',

    // Problems with what was typed
    invalidAddress:
        'Type the address in numbers, such as 192.168.1.20 or 192.168.1.20:4041.',
    notLocal:
        'Only addresses of your own network: 192.168.x.x, 10.x.x.x, or 172.16.x.x to 172.31.x.x.',
    invalidCode: 'The code has 12 letters and digits, such as K7QM-2XR9-HT4P.',

    // Why a link ended
    unreachable:
        'Nothing answered at that address. Is deno run link running, and is the phone on the same network?',
    wrongCode: 'The code is wrong. Type the code that the computer shows now.',
    busy: 'The computer is linked to another phone.',
    version:
        "The computer runs another version of the link. Update Duskcord's source on the computer, or the app.",
    refused: 'The computer closed the connection during the check.',
    protocol:
        "The computer sent something that the link doesn't know, so it ended.",
    closedByComputer: 'The computer ended the link.',
    lost: 'The connection was lost.',
    restarted: 'The link ended when the app started again.',
    withDetail: (text: string, detail: string) => `${text} (${detail})`,
    noBar: "The app couldn't draw the bar that shows a link, so it doesn't link.",
    noLoader:
        "This version of the app can't link to a computer. Install the newest Duskcord with the launcher.",
    noLink: 'There is no address and code to link again with. Type them.',

    // After the app started again
    relinkTitle: 'Computer link ended',
    relinkBody: (address: string) =>
        `The app started again, which ends the link. Link again to ${address}?`,

    // Bar at the top while linked
    linking: 'Linking...',
    linkedBar: (computer: string) => `Linked to ${computer}`,
    devTools: 'React DevTools',
    pluginCount: (count: number) => `${count} plugin${count === 1 ? '' : 's'}`,

    // What runs from the computer, on the page
    fromComputer: 'From the computer',
    devToolsRunning:
        'React DevTools shows the parts of the screens on the computer. Typing a password while it runs is not a good idea.',
    pluginFromComputer: (id: string) => `Plugin from the computer, ${id}`,
}

export const t = defineMessages(en, { tr })
