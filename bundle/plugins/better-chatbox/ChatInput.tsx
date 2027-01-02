import { createElement, memo, useEffect, useMemo } from 'react'
import { WithMarker } from './Bar'
import { parts } from './discord'
import { isPhoenix } from './phoenix'
import { DefaultSettings } from './settings'
import type { ImageStyle, ViewStyle } from 'react-native'
import type { ButtonLook, Place } from './discord'
import type { Settings } from './settings'

function getButtonLook({ colors, sizes }: Settings): ButtonLook {
    const button: ViewStyle = {}
    if (colors.buttonBackground)
        button.backgroundColor = colors.buttonBackground
    if (sizes.buttonRadius !== undefined)
        button.borderRadius = sizes.buttonRadius

    const look: ButtonLook = {}
    if (isPhoenix()) {
        // There the buttons of plugins are all that this plugin can change
        const { buttonSize, iconSize } = sizes
        if (buttonSize !== undefined)
            Object.assign(button, { width: buttonSize, height: buttonSize })

        const icon: ImageStyle = {}
        if (iconSize !== undefined) icon.width = icon.height = iconSize
        if (colors.icon) icon.tintColor = colors.icon
        if (Object.keys(icon).length) look.icon = icon
    }
    if (Object.keys(button).length) look.button = button
    if (sizes.sendRadius !== undefined)
        look.send = { borderRadius: sizes.sendRadius }
    return look
}

/** Phoenix has no bar of this plugin. There, the buttons of other plugins stay where they are, or are left out. */
const PhoenixPlace: Place = {
    side: 'left',
    setTyping() {},
    remember: (id, label, side) => parts.remember(id, label, side),
}

/**
 * Discord's chat bar with the settings of this plugin around it.
 *
 * @param useSettings The settings, or `null` after the user switched the plugin off.
 * @param onRender Called before the parts inside render for the first time.
 * @param onMount Called for each chat bar. The returned function is called when it is gone.
 */
export function createChatInput(
    useSettings: () => Settings | null,
    onRender: () => void,
    onMount: () => () => void,
) {
    return memo(function BetterChatboxInput(props: object) {
        onRender()
        useEffect(onMount, [])

        const settings = useSettings()
        const marker = useMemo(
            () => settings && parts.engine?.getMarkers(settings).bar,
            [settings],
        )
        const look = useMemo(
            () => (settings ? getButtonLook(settings) : {}),
            [settings],
        )

        const discords = createElement(parts.ChatInput!, props)
        const chatInput = isPhoenix() ? (
            <parts.Place.Provider value={PhoenixPlace}>
                {discords}
            </parts.Place.Provider>
        ) : (
            discords
        )

        return (
            <parts.Guard fallback={chatInput} resetKey={settings}>
                <WithMarker marker={marker ?? undefined}>
                    <parts.Settings.Provider
                        value={settings ?? DefaultSettings}
                    >
                        <parts.Look.Provider value={look}>
                            {chatInput}
                        </parts.Look.Provider>
                    </parts.Settings.Provider>
                </WithMarker>
            </parts.Guard>
        )
    })
}
