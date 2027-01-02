import { Component } from 'react'
import { describe } from '../env/console'
import { hostNow } from '../host'
import type { ReactNode } from 'react'

interface GuardProps {
    failed(error: unknown): void
    /** Draws something in the place of what failed. */
    instead?(error: unknown): ReactNode
    /** Another value is another try. Without it, every draw of what is around the guard is one. */
    again?: unknown
    children?: ReactNode
}

/** How often something may fail at once. After that it has to rest, and twice as long each time that it fails again. */
const MaxFailures = 3
const RestMs = 1000
const MaxRestMs = 60_000

/**
 * Counts the failures of a guard that came at once. What fails can change what is around it, as it comes or as it
 * goes. That draws it again, so without an end to it, it would fail for as long as the engine lets it.
 */
class Failures {
    private count = 0
    private last = Number.NEGATIVE_INFINITY

    private get rest() {
        const more = this.count - MaxFailures
        return more < 0 ? 0 : Math.min(RestMs * 2 ** more, MaxRestMs)
    }

    add() {
        const now = hostNow()
        const isFirst = now - this.last >= this.rest + RestMs
        this.count = isFirst ? 1 : this.count + 1
        this.last = now
    }

    /** How long it still has to rest, in milliseconds. */
    get left() {
        return Math.max(0, this.last + this.rest - hostNow())
    }
}

interface GuardState {
    error?: { cause: unknown }
    tried: unknown
    readonly failures: Failures
}

/** What a guard has to draw. It tries again once this is another one. */
const wanted = (props: GuardProps) =>
    'again' in props ? props.again : props.children

let failures = 0

/** How often something failed inside a guard so far. */
export const failureCount = () => failures

/**
 * Leaves out what fails inside it, and tells. React takes a whole tree away for an error that nothing catches, such as
 * all of Duskcord's section in the settings for one row of a plugin. When what is around the guard draws again, the
 * guard tries again, as a plugin can fail only until its data is there. After a few failures at once it rests. If a
 * draw came meanwhile, it tries again after that.
 */
export class Guard extends Component<GuardProps, GuardState> {
    override state: GuardState = {
        tried: undefined,
        failures: new Failures(),
    }
    private told: string | undefined
    private timer: ReturnType<typeof setTimeout> | undefined

    static getDerivedStateFromError(cause: unknown) {
        return { error: { cause } }
    }

    static getDerivedStateFromProps(
        props: GuardProps,
        { error, tried, failures }: GuardState,
    ) {
        const next = wanted(props)
        if (next === tried || (error && failures.left)) return null
        return { error: undefined, tried: next }
    }

    override componentDidUpdate() {
        const { error, tried, failures } = this.state
        if (!error || wanted(this.props) === tried) return

        // A draw that it let pass
        this.timer ??= setTimeout(() => {
            this.timer = undefined
            this.forceUpdate()
        }, failures.left)
    }

    override componentWillUnmount() {
        clearTimeout(this.timer)
    }

    override componentDidCatch(error: unknown) {
        failures++
        this.state.failures.add()
        // What fails at every try says so once
        const text = describe(error)
        if (text !== this.told) this.props.failed(error)
        this.told = text
    }

    override render() {
        const { error } = this.state
        if (!error) return this.props.children
        return this.props.instead?.(error.cause) ?? null
    }
}
