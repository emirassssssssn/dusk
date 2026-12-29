import { t } from './messages'
import type { LinkError, LinkStatus } from './state'

const ErrorTexts: Record<LinkError, () => string> = {
    unreachable: () => t.unreachable,
    'wrong-code': () => t.wrongCode,
    busy: () => t.busy,
    version: () => t.version,
    refused: () => t.refused,
    protocol: () => t.protocol,
    closed: () => t.closedByComputer,
    lost: () => t.lost,
    restarted: () => t.restarted,
}

/** Ends for which the loader's short reason helps, such as the name of a network error. */
const WithDetail = new Set<LinkError>(['unreachable', 'lost', 'protocol'])

/** Why a link ended, in words. */
export function describeEnd(status: Extract<LinkStatus, { state: 'closed' }>) {
    if (!status.error) return t.endedByYou
    const text = ErrorTexts[status.error]?.() ?? t.ended
    return status.detail && WithDetail.has(status.error)
        ? t.withDetail(text, status.detail)
        : text
}

/** What is wrong with what was typed, or why a link couldn't start, in words. */
export function describeProblem(problem: string) {
    switch (problem) {
        case 'invalid-address':
            return t.invalidAddress
        case 'not-local':
            return t.notLocal
        case 'invalid-code':
            return t.invalidCode
        case 'no-bar':
            return t.noBar
        case 'no-loader':
            return t.noLoader
        case 'no-link':
            return t.noLink
        default:
            return t.ended
    }
}

/** The state of a link, in words. */
export function describeStatus(status: LinkStatus) {
    switch (status.state) {
        case 'idle':
            return t.idle
        case 'connecting':
            return t.connecting(status.address)
        case 'checking':
            return t.checking
        case 'linked':
            return t.linked(status.computer, status.address)
        case 'closed':
            return describeEnd(status)
    }
}
