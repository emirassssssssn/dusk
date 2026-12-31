/**
 * Connects the style engine and the message rules to Discord and React Native.
 */

import { Tokens } from '@duskcord/discord/common/tokens'
import { getStore } from '@duskcord/discord/flux'
import { getModules, lookupModule } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import { instead } from '@duskcord/patcher'
import { I18nManager, processColor } from 'react-native'
import { applyMessageStyle, readFacts, styleMessage } from './chat'
import { StyleEngine } from './engine'
import {
    getFabricCalls,
    getFabricHookState,
    isFabricHookUsed,
    setFabricInterceptor,
} from './fabric'
import { getPhoenixStylesStatus, showPhoenixStyles } from './phoenix'
import { getActiveRules, stylesStore } from './store'
import type { DiscordModules } from '@duskcord/discord/types'
import type { ColorTools, MessageRow, RowInput } from './chat'
import type { EngineHost, EngineStatus, Payload } from './engine'
import type { FabricHookState } from './fabric'
import type { PhoenixStylesStatus } from './phoenix'
import type { CompiledRule } from './sheet/compile'
import type { Compound } from './sheet/parse'

interface PrivateInterface {
    createAttributePayload(
        props: Payload,
        attributes: Record<string, unknown>,
    ): Payload | null
    diffAttributePayloads: unknown
    ReactNativeViewConfigRegistry: {
        get(
            type: string,
        ): { validAttributes: Record<string, unknown> } | undefined
    }
}

type UserStore = DiscordModules.Flux.Store<{
    getCurrentUser(): { id?: unknown } | undefined
}>

type ThemeStore = DiscordModules.Flux.Store<{ theme: unknown }>

type RowGenerator = (input: RowInput, ...rest: unknown[]) => MessageRow

/** Tries at finding React Native's private interface. It loads with React, so a miss means it isn't there. */
const MaxInternalsTries = 10

let internals: PrivateInterface | undefined
let internalsTries = 0

/** React Native's private interface, which makes payloads as React does. */
function getInternals(): PrivateInterface | undefined {
    if (internals || internalsTries >= MaxInternalsTries) return internals
    internalsTries++
    try {
        internals = lookupModule(
            withProps<PrivateInterface>(
                'createAttributePayload',
                'diffAttributePayloads',
            ),
        )[0]
    } catch {}
    return internals
}

let userStore: UserStore | undefined
let themeStore: ThemeStore | undefined

function getUserId(): string | undefined {
    try {
        const id = userStore?.getCurrentUser()?.id
        return typeof id === 'string' ? id : undefined
    } catch {}
}

function themeColor(name: string): string | undefined {
    const { colors, internal } = Tokens.default
    const token = colors[name]
    if (token === undefined) return
    const color = internal.resolveSemanticColor(themeStore?.theme, token)
    return typeof color === 'string' ? color : undefined
}

function isRTL() {
    try {
        return Boolean(I18nManager.isRTL)
    } catch {
        return false
    }
}

const host: EngineHost = {
    createPayload: (props, attributes) =>
        getInternals()?.createAttributePayload(props, attributes),
    getViewConfig(type) {
        try {
            return getInternals()?.ReactNativeViewConfigRegistry.get(type)
        } catch {}
    },
    getUserId,
    getCalls: getFabricCalls,
    schedule: (run, ms = 0) => void setTimeout(run, ms),
    now: () => Date.now(),
    themeColor,
    isRTL,
}

const tools: ColorTools = {
    themeColor,
    isRTL,
    processColor: color => processColor(color),
}

let engine: StyleEngine | undefined
let messageRules: CompiledRule[] = []
let isChatPatched = false
let chatStyled = 0
let chatErrors = 0

export interface StylesStatus {
    hook: FabricHookState
    /** Whether React made a part through the hook */
    hookUsed: boolean
    /** Whether the engine runs, which it doesn't in recovery mode */
    running: boolean
    /** Whether React Native's private interface was found */
    internals: boolean
    engine?: EngineStatus
    chatPatched: boolean
    /** Message rows with the style of message rules */
    chatStyled: number
    chatErrors: number
    /** The rules for Discord's Phoenix client, where the app shows them. Nothing in the other client. */
    phoenix?: PhoenixStylesStatus
}

export function getStylesStatus(): StylesStatus {
    return {
        hook: getFabricHookState(),
        hookUsed: isFabricHookUsed(),
        running: engine !== undefined,
        internals: internals !== undefined,
        engine: engine?.status(),
        chatPatched: isChatPatched,
        chatStyled,
        chatErrors,
        phoenix: getPhoenixStylesStatus(),
    }
}

const hasThemeColor = (rule: CompiledRule) =>
    rule.declarations.some(
        ({ value }) =>
            typeof value === 'object' &&
            !Array.isArray(value) &&
            value.kind === 'theme',
    )

const hasMe = (compound: Compound): boolean =>
    compound.parts.some(part =>
        part.kind === 'attribute'
            ? part.value?.kind === 'me'
            : (part.selectors?.some(hasMe) ?? false),
    )

/** Text of a rule that tells two sets of message rules apart */
const ruleKey = (rule: CompiledRule) =>
    `${rule.selector.text}{${rule.declarations
        .map(
            ({ key, value, important }) =>
                `${key}:${JSON.stringify(value)}${important ? '!' : ''}`,
        )
        .join(';')}}`

/** Makes the chat draw its rows again, as it does after a change of the theme. */
function redrawChat() {
    try {
        themeStore?.emitChange()
    } catch {}
}

function patchChat() {
    getModules(
        withProps<{ generateMessageRowData: RowGenerator }>(
            'generateMessageRowData',
        ),
        exports => {
            instead(exports, 'generateMessageRowData', (args, original) => {
                const row = original(...args)
                if (!messageRules.length || !row || typeof row !== 'object')
                    return row

                try {
                    const input: RowInput = args[0] ?? {}
                    const userId = getUserId()
                    const style = styleMessage(
                        messageRules,
                        readFacts(input, row, userId),
                        { userId },
                    )
                    if (style) {
                        applyMessageStyle(row, input, style, tools)
                        chatStyled++
                    }
                } catch {
                    chatErrors++
                }
                return row
            })
            isChatPatched = true
        },
        { max: 1 },
    )
}

/** Starts the engine with the rules of the store, and follows the store, the theme and the account. */
export function startStyleEngine() {
    if (engine) return
    const current = new StyleEngine(host)
    engine = current

    const hook = getFabricHookState()
    if (hook === 'waiting' || hook === 'ready')
        setFabricInterceptor(current.interceptor)

    let rules: CompiledRule[] = []
    let messageKey = ''
    const apply = (isFirst: boolean) => {
        rules = getActiveRules()
        const message = rules.filter(rule => rule.kind === 'message')
        const key = message.map(ruleKey).join('\n')

        messageRules = message
        current.setRules(rules.filter(rule => rule.kind === 'view'))
        // Phoenix draws its screens without React, so the app shows the rules there
        showPhoenixStyles(rules, host)
        if (key !== messageKey) {
            messageKey = key
            // Rows drawn before keep the old colors until the chat draws them again
            if (!isFirst) redrawChat()
        }
    }

    apply(true)
    patchChat()

    stylesStore.subscribe((state, previous) => {
        if (
            state.enabled !== previous.enabled ||
            state.compiled !== previous.compiled ||
            state.extra !== previous.extra ||
            state.theme !== previous.theme
        )
            apply(false)
    })

    const refreshThemed = () => {
        if (!rules.some(hasThemeColor)) return
        current.refresh()
        showPhoenixStyles(rules, host)
    }
    const refreshPersonal = () => {
        if (rules.some(rule => rule.selector.compounds.some(hasMe)))
            current.refresh()
    }

    // Rules resolved before a store was found used no theme or no account
    getStore<{ theme: unknown }>('ThemeStore', store => {
        themeStore = store
        refreshThemed()
        store.addChangeListener(refreshThemed)
    })

    getStore<{ getCurrentUser(): { id?: unknown } | undefined }>(
        'UserStore',
        store => {
            userStore = store
            let userId = getUserId()
            if (userId) refreshPersonal()
            store.addChangeListener(() => {
                const next = getUserId()
                if (next === userId) return
                userId = next
                refreshPersonal()
            })
        },
    )
}
