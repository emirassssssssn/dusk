export interface Options {
    everyone: boolean
    here: boolean
    roles: boolean
}

const CodeRegex = /```[\s\S]*?```|`[^`\n]+`/g

/** Describes the mentions of many people, such as `@everyone and 2 roles`. */
export function describeMentions(
    text: string,
    options: Options,
): string | undefined {
    const plain = text.replace(CodeRegex, ' ')
    const found: string[] = []

    if (options.everyone && /@everyone\b/.test(plain)) found.push('@everyone')
    if (options.here && /@here\b/.test(plain)) found.push('@here')

    const roles = new Set(plain.match(/<@&\d+>/g)).size
    if (options.roles && roles)
        found.push(roles === 1 ? 'a role' : `${roles} roles`)

    if (!found.length) return
    const last = found.pop()
    return found.length ? `${found.join(', ')} and ${last}` : last
}
