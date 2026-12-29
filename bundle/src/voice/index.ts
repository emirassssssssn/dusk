/**
 * Leave voice when the app closes.
 *
 * Android keeps a call going after the app is swiped away from the recent apps. With the switch on,
 * the loader tells when that happens, and this leaves the voice of this device.
 * Leaving the app with the back button or the home button does not count.
 *
 * Part of the app and not a plugin. Off until the user turns it on in the settings of Duskcord.
 */

import { Stores } from '@duskcord/discord/flux'
import { lookupModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'
import { callNativeMethod } from '@duskcord/modules/native'
import { showNotice } from '@duskcord/ui'
import { DeviceEventEmitter, Platform } from 'react-native'
import { preferences } from '~/preferences'
import { leaveVoice } from './leave'
import { t } from './messages'
import type { LeaveResult, VoiceParts } from './leave'

/**
 * The loader sends this device event after the swipe. It only does so after {@link apply} turned it on.
 * An event and not a method of the bridge, as an app that closes may never give the answer of a method.
 */
const TaskRemovedEvent = 'duskcord.voice.taskRemoved'

// Checked in Discord 352.6 and 360.9
const ActionsPath = 'actions/SelectedChannelActionCreators.tsx'

function getParts(): VoiceParts | undefined {
    const store = (
        Stores as { SelectedChannelStore?: { getVoiceChannelId?(): unknown } }
    ).SelectedChannelStore

    const actions = lookupModuleWithImportedPath<{
        default?: { selectVoiceChannel?(channelId: string | null): void }
    }>(ActionsPath)[0]?.default

    if (
        typeof store?.getVoiceChannelId !== 'function' ||
        typeof actions?.selectVoiceChannel !== 'function'
    )
        return

    return {
        getVoiceChannelId: () => store.getVoiceChannelId!(),
        // No channel leaves voice. Discord's own `disconnect` would also end a call on a console.
        leave: () => actions.selectVoiceChannel!(null),
    }
}

/** Leaves voice after the swipe. Never throws, as it runs inside React Native's own events. */
function onTaskRemoved(): LeaveResult {
    try {
        return leaveVoice(getParts())
    } catch {
        return 'failed'
    }
}

/** Starts to listen for the swipe. Returns whether this React Native has device events. */
function listen() {
    if (typeof DeviceEventEmitter?.addListener !== 'function') return false

    DeviceEventEmitter.addListener(TaskRemovedEvent, onTaskRemoved)
    return true
}

/**
 * Tells the loader whether to watch for the swipe.
 *
 * @param canListen What {@link listen} gave. Without it the loader is not turned on.
 * @param isChange Whether the user just changed the switch. Tells them then if the phone can't do it.
 */
async function apply(enabled: boolean, canListen: boolean, isChange: boolean) {
    try {
        // Without a listener the loader stays off, as its event would reach nobody
        const canSee =
            enabled && !canListen
                ? false
                : await callNativeMethod('duskcord.voice.setLeaveOnClose', [
                      enabled,
                  ])

        if (enabled && isChange && !canSee)
            showNotice({
                id: 'duskcord-voice',
                kind: 'warning',
                title: t.cantSeeSwipeTitle,
                body: t.cantSeeSwipe,
                duration: 10_000,
            })
    } catch {
        // A loader without this method
    }
}

if (Platform.OS === 'android') {
    // Before the loader is turned on, so no event is lost
    const canListen = listen()

    preferences.whenLoaded().then(() => {
        // The loader watches for nothing until it is told to, so a start with the switch off says nothing
        if (preferences.get('leaveVoiceOnClose')) apply(true, canListen, false)
        preferences.onChange('leaveVoiceOnClose', enabled =>
            apply(enabled, canListen, true),
        )
    })
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        'duskcord.voice.setLeaveOnClose': [[enabled: boolean], boolean]
    }
}
