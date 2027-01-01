export type ServiceKey =
    | 'x'
    | 'tiktok'
    | 'instagram'
    | 'reddit'
    | 'bluesky'
    | 'pixiv'

export interface ServiceOptions {
    isOn: boolean
    /** Address of the preview site. */
    domain: string
}

export type Options = Record<ServiceKey, ServiceOptions>

interface Service {
    key: ServiceKey
    name: string
    /** The first group is a part of the address that stays. */
    host: RegExp
    /** Only posts, as previews of other pages already work. */
    path: RegExp
}

export const Services: Service[] = [
    {
        key: 'x',
        name: 'X (Twitter)',
        host: /^(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com$/,
        path: /^\/[^/]+\/status\/\d+/,
    },
    {
        key: 'tiktok',
        name: 'TikTok',
        host: /^(?:(?:www|m)\.)?tiktok\.com$/,
        path: /^\/(?:@[^/]+\/(?:video|photo)\/\d+|t\/\w+)/,
    },
    {
        key: 'tiktok',
        name: 'TikTok',
        host: /^((?:vm|vt)\.)tiktok\.com$/,
        path: /^\/\w+/,
    },
    {
        key: 'instagram',
        name: 'Instagram',
        host: /^(?:www\.)?instagram\.com$/,
        path: /^\/(?:[^/]+\/)?(?:p|reels?|tv)\/[\w-]+/,
    },
    {
        key: 'reddit',
        name: 'Reddit',
        host: /^(?:(?:www|old|new|m)\.)?reddit\.com$/,
        path: /^\/(?:r|u|user)\/[^/]+\/(?:comments|s)\/\w+/,
    },
    {
        key: 'bluesky',
        name: 'Bluesky',
        host: /^bsky\.app$/,
        path: /^\/profile\/[^/]+\/post\/\w+/,
    },
    {
        key: 'pixiv',
        name: 'Pixiv',
        host: /^(?:www\.)?pixiv\.net$/,
        path: /^\/(?:[a-z]{2}\/)?artworks\/\d+/,
    },
]

export const Defaults: Options = {
    x: { isOn: true, domain: 'fxtwitter.com' },
    tiktok: { isOn: true, domain: 'tnktok.com' },
    instagram: { isOn: true, domain: 'kkinstagram.com' },
    reddit: { isOn: true, domain: 'vxreddit.com' },
    bluesky: { isOn: true, domain: 'fxbsky.app' },
    pixiv: { isOn: true, domain: 'phixiv.net' },
}

const CodeRegex = /(```[\s\S]*?```|`[^`\n]+`)/
/** Links in angle brackets have no preview on purpose. */
const LinkRegex = /(<?)https?:\/\/([a-z0-9.-]+)(\/[^\s<>|)\]]+)/gi
const DomainRegex = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i

export const isDomain = (text: string) => DomainRegex.test(text)

/** Moves links of posts to the preview sites, outside of code. */
export function fixLinks(text: string, options: Options): string {
    return text
        .split(CodeRegex)
        .map((part, index) =>
            index % 2
                ? part
                : part.replace(
                      LinkRegex,
                      (link, bracket: string, host: string, path: string) =>
                          bracket ? link : fixLink(link, host, path, options),
                  ),
        )
        .join('')
}

function fixLink(link: string, host: string, path: string, options: Options) {
    for (const service of Services) {
        const match = service.host.exec(host.toLowerCase())
        if (!match || !service.path.test(path)) continue

        const { isOn, domain } = options[service.key]
        return isOn && isDomain(domain)
            ? `https://${match[1] ?? ''}${domain}${path}`
            : link
    }

    return link
}
