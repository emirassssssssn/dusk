import './env/install'
import './modules'

import { showEntry } from './discord/entry'
import { FluxDispatcher } from './discord/flux'
import { tellWants } from './discord/messages'
import { closePage } from './discord/navigation'
import { closeOverlaysOfUser, closeTopOverlay } from './discord/overlays'
import { pageOfSurface } from './discord/pages'
import {
    callJSMethod,
    receiveBridgeAnswer,
    registerCallable,
} from './env/bridge'
import { describe } from './env/console'
import { runTimers } from './env/timers'
import { hostLog, hostMessages, LogLevel } from './host'
import { bootBundle, runLateModules } from './metro/boot'
import { ReactNative } from './modules/react-native'
import {
    AppState,
    DeviceEventEmitter,
    handleBackPress,
    setAppState,
} from './native/apis'
import { receiveAppAnswer } from './native/app'
import { setLightTheme, setThemeBase } from './native/theme'
import { dispatchViewEvent } from './render/reconciler'

/** What the app sends in. Each message is a list that starts with its kind. */
type Message =
    /** The answer to a call that was started without waiting. */
    | ['bridge', id: number, answer: string]
    /** A call of a function that the bundle registered for the app. */
    | ['call', module: string, method: string, args: unknown[]]
    /** Something the user did with a view that Duskcord drew, with what Phoenix tells about it as JSON. */
    | ['event', view: number, name: string, payload: string | null]
    /** Discord changed between its dark and its light theme. */
    | ['theme', light: boolean]
    | ['base', name: string]
    /** The user went back from a page in Phoenix's own way, which closed it on screen. */
    | ['back', surface: number]
    /** Phoenix stopped showing a page, as when its settings close. Nothing is asked, the page closes. */
    | ['gone', surface: number]
    /** Discord came to the screen (`active`) or left it (`background`). */
    | ['appState', state: string]

function report(error: unknown) {
    hostLog(LogLevel.Error, describe(error))
}

// React Native's module for events from native code, which the app uses to tell the bundle that something changed
registerCallable('RCTDeviceEventEmitter', () => ({
    emit: (name: string, ...args: unknown[]) =>
        DeviceEventEmitter.emit(name, ...args),
}))

/**
 * The user went back from a page, with the button of the phone or with a swipe. A sheet or a page inside a page
 * takes that first, as it does in the other client. The app asks, and puts the page back on screen for a yes.
 */
function wentBack(surface: number): boolean {
    if (closeTopOverlay() || handleBackPress()) return true

    const page = pageOfSurface(surface)
    if (page) closePage(page)
    return false
}

/** The page left the screen without a press of the user, so what hangs on it goes with it. */
function pageGone(surface: number) {
    closeOverlaysOfUser()

    const page = pageOfSurface(surface)
    if (page) closePage(page)
}

function receive(message: Message) {
    switch (message[0]) {
        case 'bridge':
            if (!receiveAppAnswer(message[1], message[2]))
                receiveBridgeAnswer(message[1], message[2])
            return
        case 'call':
            return callJSMethod(message[1], message[2], message[3])
        case 'event':
            dispatchViewEvent(
                message[1],
                message[2],
                message[3] == null ? undefined : JSON.parse(message[3]),
            )
            return
        case 'theme':
            return setLightTheme(message[1])
        case 'base':
            return setThemeBase(message[1])
        case 'back':
            wentBack(message[1])
            return
        case 'gone':
            return pageGone(message[1])
        case 'appState':
            if (setAppState(message[1])) tellAppState()
            return
    }
}

/** Discord tells its own code about the state of the app with this event. Duskcord and plugins listen to it. */
function tellAppState() {
    void FluxDispatcher.dispatch({
        type: 'APP_STATE_UPDATE',
        state: AppState.currentState,
    })
}

const exposed = globalThis as unknown as Record<string, unknown>

/** The app calls this when its alarm rings or a message waits. It never throws. */
exposed.__phoenixPump = () => {
    const waiting = hostMessages()

    if (waiting)
        for (const message of JSON.parse(waiting) as Message[])
            try {
                receive(message)
            } catch (error) {
                report(error)
            }

    runTimers(report)
}

/**
 * The app calls this when the user goes back from a page of Duskcord. Returns whether something on the page took
 * it, so the page has to stay.
 */
exposed.__phoenixBack = (surface: number): boolean => {
    try {
        return wentBack(surface)
    } catch (error) {
        report(error)
        return false
    }
}

/** Runs a step of the start in a turn of its own, so the promises of the step before are settled, as in React Native. */
function later(step: () => void) {
    setTimeout(() => {
        try {
            step()
        } catch (error) {
            report(error)
        }
    }, 0)
}

/**
 * The app calls this once, after it loaded the Duskcord bundle. The start goes on in the turns after this one, so
 * the app has to keep calling the pump.
 */
exposed.__phoenixBoot = () => {
    // The first two stages of the bundle, as when Discord's own bundle is evaluated
    bootBundle()
    // From here on the app passes on what Discord's gateway tells. Each patch on a message tells for itself.
    tellWants()

    later(() => {
        // The last stage, as when React Native runs the app
        const registry = ReactNative.AppRegistry as {
            runApplication(name: string, parameters: unknown): void
        }
        registry.runApplication('Discord', {})

        later(() => {
            // Discord loads the modules of its settings when the settings are first opened. The bundle waits for
            // them from its last stage on.
            runLateModules()
            showEntry()

            // Discord sends this once it runs. Duskcord takes it as the sign that the start went well.
            later(tellAppState)
        })
    })
}
