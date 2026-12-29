import { iconComponent } from '../discord/design/icons'
import { answerLocally } from '../env/bridge'
import { defineInBundle, requireFromBundle } from '../metro/boot'
import {
    define,
    Empty,
    esModule,
    idOf,
    knownFinds,
    takeId,
} from '../metro/table'
import { findDrawable } from '../native/drawables'
import { ClassCallCheckId, CreateClassId } from './core'

/**
 * Images by number.
 *
 * In React Native every image of the app is a small module that registers itself here and exports its number.
 * Duskcord finds images by name through this registry: it remembers which module registered which name.
 *
 * Phoenix keeps Discord's images as Android drawables. So an image module is made here the moment a name is asked
 * for, if Phoenix has a drawable for it.
 */

export interface AssetRecord {
    __packager_asset?: boolean
    name: string
    type: string
    width?: number
    height?: number
    /** Images that Duskcord or a plugin registered bring their own address. */
    uri?: string
    id?: number
    moduleId?: number
    /** The address of the drawable in Phoenix. */
    phoenix?: string
}

const assets: AssetRecord[] = []

export const AssetsRegistry = {
    registerAsset(asset: AssetRecord): number {
        return assets.push(asset)
    },
    getAssetByID(id: number): AssetRecord | undefined {
        return assets[id - 1]
    },
}

export interface ImageSource {
    uri?: string
    width?: number
    height?: number
    scale?: number
}

type SourceTransformer = (argument: {
    asset: AssetRecord
}) => ImageSource | undefined | null

const transformers: SourceTransformer[] = []

/** Turns what an image got as its source into an address. */
export function resolveAssetSource(source: unknown): ImageSource | null {
    if (source == null) return null
    if (Array.isArray(source)) return resolveAssetSource(source[0])
    if (typeof source === 'object') return source as ImageSource
    if (typeof source !== 'number') return null

    const asset = AssetsRegistry.getAssetByID(source)
    if (!asset) return null

    for (const transform of transformers) {
        const result = transform({ asset })
        if (result) return result
    }

    if (asset.phoenix)
        return {
            uri: asset.phoenix,
            width: asset.width,
            height: asset.height,
            scale: 1,
        }
    if (asset.uri)
        return {
            uri: asset.uri,
            width: asset.width,
            height: asset.height,
            scale: 1,
        }
    return null
}

resolveAssetSource.addCustomSourceTransformer = (
    transform: SourceTransformer,
) => void transformers.push(transform)
resolveAssetSource.setCustomSourceTransformer = (
    transform: SourceTransformer,
) => {
    transformers.length = 0
    transformers.push(transform)
}

Object.defineProperty(resolveAssetSource, 'name', {
    value: 'resolveAssetSource',
})

// The bundle finds the registry by its place: the module after it depends on two Babel helpers and on the two
// modules after itself, and one module only passes the registry on.
const OriginalRegistryId = define('assets-registry', () => AssetsRegistry)

define('AssetSourceResolver', () => function AssetSourceResolver() {}, {
    deps: id => [ClassCallCheckId, CreateClassId, id + 1, id + 2, Empty, Empty],
})

export const AssetsRegistryId = define(
    'assets-registry (passed on)',
    () => AssetsRegistry,
    {
        deps: () => [OriginalRegistryId],
    },
)

define('resolveAssetSource', () => resolveAssetSource)

/** Names that were asked for, with the module that registers each. */
const known = new Map<string, Record<string, number>>()

function assetModuleFor(name: string): Record<string, number> | undefined {
    const drawable = findDrawable(name)
    if (!drawable) return

    const id = takeId()

    defineInBundle({
        id,
        name: `image ${name}`,
        dependencies: [AssetsRegistryId],
        // Through the object, as the bundle patches `registerAsset` to learn the module of each image
        make: () =>
            AssetsRegistry.registerAsset({
                __packager_asset: true,
                name,
                type: 'png',
                width: drawable.width,
                height: drawable.height,
                phoenix: drawable.uri,
            }),
    })

    // Phoenix has one drawable for a name, whatever kind of file React Native had
    const entry = { png: id, svg: id }
    known.set(name, entry)
    return entry
}

/**
 * What Duskcord remembers about images between starts: a name, and per file type the module that registers it.
 * Here nothing is stored. A name is looked up when it is asked for.
 */
const names: Record<string, Record<string, number>> = new Proxy(
    {},
    {
        get(custom: Record<string, Record<string, number>>, name) {
            if (typeof name !== 'string') return undefined
            return known.get(name) ?? custom[name] ?? assetModuleFor(name)
        },
        has: (custom, name) =>
            typeof name === 'string' && (known.has(name) || name in custom),
        ownKeys: custom => [
            ...known.keys(),
            ...Object.keys(custom).filter(name => !known.has(name)),
        ],
        getOwnPropertyDescriptor(custom, name) {
            if (typeof name !== 'string') return undefined
            const value = known.get(name) ?? custom[name]
            return (
                value && {
                    value,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                }
            )
        },
    },
)

answerLocally('duskcord.caches.assets.read', () => ({
    data: names,
    version: 2,
}))
answerLocally('duskcord.caches.assets.write', () => null)

/** The search for an icon component names the component, then its images if it has more than one. */
const IconSearch = /^duskcord\.utils\.discord\.generatedIconComponent\((.+)\)$/

/**
 * In React Native every icon is a module with a component in it. One is made here when it is searched for, around
 * the image of the same name.
 */
function iconModuleFor(search: string): Record<number, number> | undefined {
    const [component, ...images] = search.split(',')
    if (!component) return

    // An icon of two parts shows its main part
    const image =
        images.find(name => name.endsWith('-primary')) ?? images[0] ?? component
    const entry = names[image]
    if (!entry) return

    const imageModule = entry.png ?? Object.values(entry)[0]!
    const source = requireFromBundle<number>(imageModule)
    const id = takeId()

    defineInBundle({
        id,
        name: `icon ${component}`,
        // The end of this list is what the search of the bundle looks at
        dependencies: [
            idOf('Tokens'),
            imageModule,
            idOf('BaseIconImage'),
            idOf('ImportTracker'),
        ],
        make: () => esModule({ [component]: iconComponent(component, source) }),
    })

    return { [id]: 3 }
}

/** What the bundle found in earlier starts, by the key of the search. Here it is what the module table says. */
function finds() {
    return new Proxy(knownFinds(), {
        get(known, key) {
            if (typeof key !== 'string') return undefined
            if (key in known) return known[key]

            const icon = IconSearch.exec(key)
            const made = icon && iconModuleFor(icon[1]!)
            if (made) known[key] = made
            return made ?? undefined
        },
    })
}

answerLocally('duskcord.caches.modules.read', () => ({
    version: 3,
    blacklist: [],
    finds: finds(),
}))
answerLocally('duskcord.caches.modules.write', () => null)
