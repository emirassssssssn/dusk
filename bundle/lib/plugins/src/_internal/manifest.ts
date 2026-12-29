import type { PluginManifest, PluginVersion } from '../types'
import { formatPluginContributor } from '../utils'
import type { InternalPluginManifest } from './types'

/** Manifest schema version internal plugins are written against. */
// TODO: This has to be shared from native somehow
export const ManifestFormat = 1

export const ApiDependencyId = 'duskcord.api'
export const DiscordDependencyId = 'discord'

/** IDs any plugin may depend on without another plugin declaring them. */
export const ReservedDependencyIds: ReadonlySet<string> = new Set([
    ApiDependencyId,
    DiscordDependencyId,
])

export function isReservedDependency(id: string) {
    return ReservedDependencyIds.has(id)
}

export function parseBundleVersion(version: string): PluginVersion {
    const [segments, label] = version.split('-')
    const nums = segments!.split('.').map(Number)
    return label ? { nums, label } : { nums }
}

/** A version as `Version.kt` in core writes it: numbers, then a label for a version before a release. */
export const VersionRegex = /^\d+(?:\.\d+)*(?:-[a-z0-9]+)?$/

const RangeBoundRegex = /^(<=|>=|<|>|=)(\d+(?:\.\d+)*)$/

function compareNumbers(a: number[], b: number[]) {
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
        const difference = (a[index] ?? 0) - (b[index] ?? 0)
        if (difference) return Math.sign(difference)
    }
    return 0
}

/** Whether a range, `*` or bounds like `>=1.0 <2`, is written right. */
export function isValidRange(range: string) {
    const text = range.trim()
    return (
        text === '*' ||
        (text !== '' &&
            text.split(/\s+/).every(bound => RangeBoundRegex.test(bound)))
    )
}

/**
 * Whether a version is in a range, compared on its numbers only, as `VersionRange.satisfies` in core does: `1.5-rc`
 * is in `>=1.0 <2`, and `2.0-rc` isn't in `<2`. `false` for a range that isn't written right.
 */
export function satisfiesRange(range: string, version: PluginVersion) {
    const text = range.trim()
    if (text === '*') return true
    if (!isValidRange(text)) return false

    return text.split(/\s+/).every(bound => {
        const [, op, nums] = RangeBoundRegex.exec(bound)!
        const order = compareNumbers(version.nums, nums!.split('.').map(Number))
        switch (op) {
            case '<':
                return order < 0
            case '<=':
                return order <= 0
            case '>':
                return order > 0
            case '>=':
                return order >= 0
            default:
                return order === 0
        }
    })
}

export function isEnabledByDefault(manifest: InternalPluginManifest): boolean {
    const { essential, enabledByDefault } = manifest
    if (essential) return true
    return enabledByDefault === 'dev' ? __DEV__ : enabledByDefault === true
}

export function completeInternalManifest(
    manifest: InternalPluginManifest,
    version: PluginVersion,
): PluginManifest {
    manifest.version =
        typeof manifest.version === 'string'
            ? parseBundleVersion(manifest.version)
            : (manifest.version ?? version)
    manifest.format ??= ManifestFormat
    manifest.author = formatPluginContributor(manifest.author)
    manifest.contributors = manifest.contributors?.map(formatPluginContributor)

    if (!isReservedDependency(manifest.id)) {
        manifest.dependencies ??= {}
        manifest.dependencies[ApiDependencyId] ??= { version: '*' }
        manifest.dependencies[DiscordDependencyId] ??= { version: '*' }
    }

    // Drop the extra props
    const { essential, enabledByDefault, api, build, ...rest } = manifest
    return rest as PluginManifest
}
