/**
 * Settles the hook on React Native's calls at the preinit stage, once the plugin system knows the boot, before
 * Discord's own modules load.
 *
 * Recovery mode takes the hook away, as it leaves the look of the app to Discord, so a hook that breaks the app
 * can't break recovery too. A normal boot tries the hook again, for an app that set up its renderer's global after
 * Duskcord loaded.
 */

import { isDefaultsOnlyBoot } from '@duskcord/plugins/_'
import { installFabricHook, removeFabricHook } from './fabric'

try {
    if (isDefaultsOnlyBoot) removeFabricHook()
    else installFabricHook()
} catch {}
