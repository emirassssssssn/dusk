import { getAssetIdByName } from '@duskcord/assets'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import type { AssetId } from '@duskcord/assets/types'
import type { DiscordModules } from '@duskcord/discord/types'

type IconComponent = DiscordModules.Components.BaseIconImage

/** Name of a Discord icon such as `CopyIcon`, or an icon component. */
export type UiIcon = string | IconComponent

const components = new Map<string, IconComponent>()

/** Returns the icon component of {@link icon}, or `undefined` for an unknown name. */
export function getIconComponent(
    icon: UiIcon | undefined,
): IconComponent | undefined {
    if (typeof icon !== 'string') return icon

    let component = components.get(icon)
    if (!component)
        try {
            component = lookupGeneratedIconComponent(icon)
            if (component) components.set(icon, component)
        } catch {}

    return component
}

/** Returns the asset ID of an icon name, for components that take an image source. */
export function getIconAssetId(icon: UiIcon | undefined): AssetId | undefined {
    if (typeof icon !== 'string') return

    try {
        return getAssetIdByName(icon)
    } catch {}
}
