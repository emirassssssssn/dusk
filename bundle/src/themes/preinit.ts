/**
 * Themes change the colors of the whole app.
 *
 * Part of the app and not a plugin, as a theme has to be ready before Discord reads its first color.
 *
 * @see {@link file://../../../docs/themes.md}
 */

import { getModules } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import { isDefaultsOnlyBoot } from '@duskcord/plugins/_'
import { createThemeEngine } from './engine'
import { loadThemes, startThemes } from './store'
import type { SemanticColor } from './palette'
import type { FixedTheme } from './store'

import './discord'

loadThemes()

// ../discord_common/js/packages/tokens/native.tsx
getModules(
    withProps<{
        RawColor: Record<string, string>
        SemanticColor: Record<string, SemanticColor>
        /** Only where Duskcord stands in for Discord's tokens, in Discord's Phoenix client. */
        duskcordFixedTheme?: FixedTheme
    }>('RawColor', 'SemanticColor'),
    ({ RawColor, SemanticColor, duskcordFixedTheme }) => {
        try {
            startThemes(
                createThemeEngine({ raw: RawColor, semantic: SemanticColor }),
                // Recovery mode has to look like Discord, whatever the theme is
                !isDefaultsOnlyBoot,
                duskcordFixedTheme,
            )
        } catch (e) {
            console.error('Failed to start the themes', e)
        }
    },
    { max: 1 },
)
