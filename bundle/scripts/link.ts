/**
 * `deno run link`: links a phone with Duskcord to this computer. Shows the phone's console here and runs the code
 * typed here on the phone, shows its screens in React DevTools, and runs plugins from their folders here on it. See
 * `docs/developer-tools.md` in the repository.
 */

import { readFileSync } from 'node:fs'
import { hostname, networkInterfaces } from 'node:os'
import { clearLine, createInterface, cursorTo } from 'node:readline'
import chalk from 'chalk'
import pkg from '../package.json' with { type: 'json' }
import {
    describeRefusal,
    describeRelayEvent,
    describeUnlink,
    describeWatchEvent,
    formatHelp,
    formatLogLine,
    formatResult,
    listAddresses,
    parseDevToolsArgument,
    parseInput,
} from './link/cli'
import { createDevToolsRelay } from './link/devtools'
import {
    createCode,
    DefaultLinkPort,
    formatCode,
    MaxMessageBytes,
} from './link/protocol'
import { createLinkServer } from './link/server'
import { createPluginWatcher } from './link/watch'
import type {
    ComputerMessage,
    PhoneFeature,
    PhoneMessage,
} from './link/protocol'

/** Tries with a wrong code, after which the code changes. */
const WrongCodeLimit = 3

const Prompt = 'duskcord> '
const PastePrompt = '... '

function readPort() {
    const index = process.argv.indexOf('--port')
    if (index < 0) return DefaultLinkPort

    const port = Number(process.argv[index + 1])
    if (Number.isInteger(port) && port >= 1 && port <= 65535) return port
    console.error(chalk.red('--port needs a number from 1 to 65535.'))
    process.exit(1)
}

const port = readPort()
let code = createCode()
let wrongCodes = 0
let nextRunId = 1
let showLogs = true
let paste: string[] | undefined
let isClosing = false
let isHandlingLine = false
const isTerminal = process.stdout.isTTY === true
const waiting = new Set<number>()
/** What the linked phone can do besides running code, from its first message. */
let features = new Set<PhoneFeature>()

const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: Prompt,
})

/** The prompt, only in a terminal, as text sent on to a file or a program needs none. */
function showPrompt() {
    if (isTerminal && !isClosing) prompt.prompt(true)
}

/** Writes above the prompt, and keeps what is typed in it. */
function print(text: string) {
    if (!isTerminal || isClosing) {
        console.log(text)
        return
    }
    clearLine(process.stdout, 0)
    cursorTo(process.stdout, 0)
    process.stdout.write(`${text}\n`)
    // A typed line shows the prompt once, when it is done
    if (!isHandlingLine) showPrompt()
}

function changeCode(reason?: string) {
    code = createCode()
    wrongCodes = 0
    server.setCode(code)
    print(
        `${reason ? chalk.yellow(`${reason} `) : ''}The new code is ${chalk.bold(formatCode(code))}`,
    )
}

/** Sends a message for React DevTools or a plugin, in pieces where it is long and the phone takes them. */
const sendLong = (message: ComputerMessage) =>
    server.send(message, features.has('parts'))

const devtools = createDevToolsRelay({
    send: sendLong,
    report: event => print(describeRelayEvent(event, chalk)),
})

const plugins = createPluginWatcher({
    send: sendLong,
    report: event => print(describeWatchEvent(event, chalk)),
})

function handleMessage(message: PhoneMessage) {
    switch (message.type) {
        case 'info':
            features = new Set(
                Array.isArray(message.features) ? message.features : [],
            )
            print(
                chalk.gray(
                    `${message.app} ${message.version} on Discord ${message.discord}, ${message.system}`,
                ),
            )
            if (features.has('plugins')) plugins.linked()
            else if (plugins.list().length)
                print(
                    chalk.yellow(
                        "This version of Duskcord on the phone can't run plugins from here. Update it to use .watch.",
                    ),
                )
            break
        case 'logs':
            if (showLogs && message.lines.length)
                print(
                    message.lines
                        .map(line => formatLogLine(line, chalk))
                        .join('\n'),
                )
            break
        case 'result':
            waiting.delete(message.id)
            print(formatResult(message, chalk))
            break
        case 'devtools':
        case 'devtools-state':
            devtools.handle(message)
            break
        case 'plugin-state':
            plugins.handle(message)
            break
    }
}

const server = createLinkServer({
    code,
    name: hostname(),
    onEvent(event) {
        switch (event.type) {
            case 'linked':
                wrongCodes = 0
                print(chalk.green(`Linked to the phone at ${event.address}.`))
                break
            case 'message':
                handleMessage(event.message)
                break
            case 'unlinked': {
                const unanswered = waiting.size
                waiting.clear()
                features = new Set()
                devtools.unlinked()
                plugins.unlinked()
                print(
                    chalk.yellow(describeUnlink(event.reason)) +
                        (unanswered
                            ? chalk.gray(` ${unanswered} code got no result.`)
                            : ''),
                )
                if (!isClosing) print(chalk.gray('Waiting for a phone.'))
                break
            }
            case 'refused': {
                const text = `${event.address}: ${describeRefusal(event.reason)}`
                if (event.reason !== 'wrong-code' && event.reason !== 'left') {
                    print(chalk.gray(text))
                    break
                }
                print(chalk.yellow(text))
                if (++wrongCodes >= WrongCodeLimit)
                    changeCode(
                        `${WrongCodeLimit} tries with a wrong code, so the code changed.`,
                    )
                break
            }
        }
    },
})

function runOnPhone(text: string) {
    if (!server.isLinked()) {
        print(
            chalk.yellow(
                'No phone is linked. Type the address and the code in Duskcord on the phone first.',
            ),
        )
        return
    }

    const message = { type: 'run', id: nextRunId, code: text } as const
    if (Buffer.byteLength(JSON.stringify(message)) > MaxMessageBytes) {
        print(chalk.red("The code is too long to send: it can't be over 1 MB."))
        return
    }
    if (!server.send(message)) {
        print(chalk.red("Couldn't send the code, as the link just ended."))
        return
    }
    nextRunId++
    waiting.add(message.id)
}

/** Whether the linked phone can do {@link feature}, else says why not. */
function canUse(feature: PhoneFeature) {
    if (!server.isLinked()) {
        print(
            chalk.yellow(
                'No phone is linked. Type the address and the code in Duskcord on the phone first.',
            ),
        )
        return false
    }
    if (features.has(feature)) return true
    print(
        chalk.yellow(
            "This version of Duskcord on the phone can't do that. Update Duskcord on the phone.",
        ),
    )
    return false
}

function handleDevTools(argument: string) {
    const command = parseDevToolsArgument(argument)
    if (!command) {
        print(
            chalk.yellow(
                'Type .devtools, .devtools with a port such as 8098, or .devtools stop.',
            ),
        )
        return
    }
    if (command.type === 'stop') {
        if (devtools.stop())
            print(
                describeRelayEvent({ type: 'stopped', by: 'computer' }, chalk),
            )
        else print(chalk.gray("React DevTools doesn't run."))
        return
    }
    if (!canUse('devtools')) return
    if (devtools.getState() !== 'idle') {
        print(
            chalk.gray('React DevTools runs already. .devtools stop ends it.'),
        )
        return
    }
    void devtools.start(command.port)
}

function handleWatch(path: string) {
    if (!path) {
        print(
            chalk.yellow(
                'Name the folder of the plugin: .watch plugins/my-plugin',
            ),
        )
        return
    }
    // A folder can be watched before a phone links, so only a phone that can't run plugins stops it
    if (server.isLinked() && !features.has('plugins')) {
        canUse('plugins')
        return
    }
    plugins.add(path)
}

function runFile(path: string) {
    if (!path) {
        print(chalk.yellow('Name the file: .run path/to/file.js'))
        return
    }
    let text: string
    try {
        text = readFileSync(path, 'utf8')
    } catch (error) {
        print(chalk.red(`Couldn't read ${path}: ${(error as Error).message}`))
        return
    }
    runOnPhone(text)
}

prompt.on('line', line => {
    isHandlingLine = true
    try {
        handleLine(line)
    } finally {
        isHandlingLine = false
    }
    showPrompt()
})

function handleLine(line: string) {
    if (paste) {
        if (line.trim() === '.end') {
            const text = paste.join('\n')
            paste = undefined
            prompt.setPrompt(Prompt)
            if (text.trim()) runOnPhone(text)
        } else paste.push(line)
        return
    }

    const input = parseInput(line)
    if (input.type === 'code') runOnPhone(input.code)
    else if (input.type === 'command')
        switch (input.name) {
            case 'help':
                print(formatHelp(chalk))
                break
            case 'logs':
                showLogs = !showLogs
                print(
                    chalk.gray(
                        showLogs
                            ? "The console's lines show again."
                            : "The console's lines are hidden. Type .logs to show them.",
                    ),
                )
                break
            case 'paste':
                paste = []
                prompt.setPrompt(PastePrompt)
                print(chalk.gray('Paste the code, then type .end on a line.'))
                break
            case 'run':
                runFile(input.argument)
                break
            case 'devtools':
                handleDevTools(input.argument)
                break
            case 'watch':
                handleWatch(input.argument)
                break
            case 'unwatch':
                if (!plugins.remove(input.argument))
                    print(
                        chalk.gray(
                            input.argument
                                ? `No watched plugin is ${input.argument}.`
                                : 'No plugin is watched.',
                        ),
                    )
                break
            case 'code':
                changeCode()
                break
            case 'unlink':
                if (server.isLinked()) server.unlink()
                else print(chalk.gray('No phone is linked.'))
                break
            case 'exit':
                isClosing = true
                prompt.close()
                return
        }
}

prompt.on('SIGINT', () => {
    if (!paste) {
        isClosing = true
        prompt.close()
        return
    }
    paste = undefined
    prompt.setPrompt(Prompt)
    print(chalk.gray('The paste was left.'))
})

prompt.on('close', async () => {
    isClosing = true
    plugins.close()
    devtools.stop()
    server.unlink()
    await server.close()
    process.exit(0)
})

try {
    await server.listen(port)
} catch (error) {
    isClosing = true
    console.error(
        chalk.red(
            `Couldn't listen on port ${port}: ${(error as Error).message}\nIs deno run link running already? Another port: deno run link --port 4042`,
        ),
    )
    process.exit(1)
}

const addresses = listAddresses(
    networkInterfaces(),
    port,
    server.listensOnIpv6(),
)
const width = Math.max(0, ...addresses.map(({ address }) => address.length))

console.info(
    chalk.redBright(`\nDuskcord link ${chalk.white(`v${pkg.version}`)}\n`),
)
console.info(
    'On the phone, open the Duskcord settings, then Computer link, and type:\n',
)
if (addresses.length)
    addresses.forEach(({ name, address }, index) =>
        console.info(
            `  ${index ? '         ' : 'Address  '}${chalk.bold(address.padEnd(width))}  ${chalk.gray(name)}`,
        ),
    )
else
    console.info(
        chalk.yellow(
            '  This computer has no address of a home or office network. Is it on Wi-Fi or a cable?',
        ),
    )
console.info(`  Code     ${chalk.bold(formatCode(code))}\n`)
console.info(
    chalk.gray(
        'Link only a phone that is yours: the code typed here runs in its Discord. Type .help for the commands.\n',
    ),
)
showPrompt()
