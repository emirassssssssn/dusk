import { DiscordButtons } from './layout'
import { readSettings } from './settings'
import type { PluginApi } from '@duskcord/plugins/types'
import type { Settings } from './settings'
import type { Storage } from './store'

/**
 * The chat bar of Discord's Phoenix client.
 *
 * Phoenix draws the bar without React, so the parts of this plugin can't take its place there. The app can still
 * change a view of Phoenix by the name that Discord gave it, through a style sheet. So the buttons of Discord that
 * the user took out of the bar are gone there too, and the text has the user's color. The buttons that the user added
 * stand together in the bar, see `PhoenixButtons.tsx`. Discord's own buttons keep their places and their look.
 */

/** The names that Phoenix gives the buttons that Discord always has. */
const Names: Record<(typeof DiscordButtons)[number], string> = {
    plus: 'composer.attachments',
    gift: 'composer.gift',
    emoji: 'composer.expressions',
}

const SheetKey = 'phoenix'

/** Rules that hide the buttons of Discord that the user took out of the bar, and color the text. */
export function phoenixSheet({ layout, colors }: Settings): string {
    // Discord's own order has every button.
    // A button that the layout doesn't know yet shows, as in the other client
    const rules = DiscordButtons.filter(id => layout?.hidden.includes(id)).map(
        id => `[accessibilityId="${Names[id]}"] { display: none }`,
    )
    if (colors.text)
        rules.push(`[accessibilityId="composer"] { color: ${colors.text} }`)
    return rules.join('\n')
}

export const isPhoenix = () =>
    (globalThis as { __DUSKCORD_PHOENIX__?: unknown }).__DUSKCORD_PHOENIX__ ===
    true

/**
 * Changes Phoenix's own parts of the bar, and follows the settings. Does nothing in the other client, where the parts
 * of the plugin are the bar.
 *
 * @returns A function that gives Phoenix's parts back.
 */
export function showInPhoenix(
    storage: Storage,
    styles: PluginApi['styles'] | undefined,
): () => void {
    // Duskcord before 1.16 has no style sheets for plugins
    if (!isPhoenix() || !styles) return () => {}

    let shown: string | undefined
    const show = () => {
        const sheet = phoenixSheet(readSettings(storage.cache))
        if (sheet === shown) return
        shown = sheet
        if (sheet) styles.add(sheet, SheetKey)
        else styles.remove(SheetKey)
    }

    show()
    const unsubscribe = storage.subscribe(show)
    storage.get().then(show, () => {})

    return () => {
        unsubscribe()
        styles.remove(SheetKey)
    }
}
