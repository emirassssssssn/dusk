import { sendNativeColors } from './store'
import { startThemeStyles } from './styles'

/** Late, as Discord has more important things to do when it starts. */
const NativeColorsDelay = 5000

// Before the style engine starts, so the styles of a kept theme show on the first screen
try {
    startThemeStyles()
} catch (e) {
    console.error('Failed to show the styles of the theme', e)
}

setTimeout(() => {
    sendNativeColors().catch(e =>
        console.error('Failed to send the colors to the app', e),
    )
}, NativeColorsDelay)
