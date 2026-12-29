import { isPattern, matches } from './match'

/**
 * Discord renamed its kinds of text in version 360: `text-md/medium` became `body-md/medium`, `text-xxs` became
 * `footnote`, `code` became `mono-md/bold`, and the new kinds lost the `experimental/` in front of them.
 *
 * A theme should work with both, so a rule for one name is also a rule for its twins.
 */

const Prefix = 'experimental/'

/** The other names of a kind of text, in the Discord before and after the change. */
export function getTextTwins(name: string): string[] {
    const plain = name.startsWith(Prefix) ? name.slice(Prefix.length) : name
    const names = [plain]

    let found: RegExpExecArray | null
    if ((found = /^text-(xs|sm|md|lg)\/(\w+)$/.exec(plain)))
        names.push(`body-${found[1]}/${found[2]}`)
    else if ((found = /^body-(xs|sm|md|lg)\/(\w+)$/.exec(plain)))
        names.push(`text-${found[1]}/${found[2]}`)
    else if ((found = /^text-xxs\/(\w+)$/.exec(plain)))
        names.push(`footnote/${found[1]}`)
    else if ((found = /^footnote\/(\w+)$/.exec(plain)))
        names.push(`text-xxs/${found[1]}`)
    else if (plain === 'code') names.push('mono-md/bold')
    else if (plain === 'mono-md/bold') names.push('code')

    return names
        .flatMap(other => [other, Prefix + other])
        .filter(other => other !== name)
}

/**
 * The rules for a kind of text, also those that name one of its twins.
 *
 * Patterns come first, then the twins, and the name itself says the most.
 */
export function findTextRules<T extends { pattern: string }>(
    rules: readonly T[],
    name: string,
): T[] {
    if (!rules.length) return []
    const twins = getTextTwins(name)
    const names = [...twins, name]
    return [
        ...rules.filter(
            ({ pattern }) =>
                isPattern(pattern) &&
                names.some(other => matches(pattern, other)),
        ),
        ...rules.filter(({ pattern }) => twins.includes(pattern)),
        ...rules.filter(({ pattern }) => pattern === name),
    ]
}

/** All values for a kind of text in one rule, where a later one replaces an earlier one. */
export const mergeTextRules = <T extends { pattern: string }>(
    rules: readonly T[],
    name: string,
): Partial<T> => Object.assign({}, ...findTextRules(rules, name))

/** Names with their twins, to check whether a theme names a kind of text that exists. */
export const withTextTwins = (names: readonly string[]): Set<string> =>
    new Set(names.flatMap(name => [name, ...getTextTwins(name)]))
