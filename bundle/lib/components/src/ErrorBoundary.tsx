import { Design } from '@duskcord/discord/design'
import { Component } from 'react'
import { View } from 'react-native'
import { t } from './messages'
import type { ReactNode } from 'react'

export interface ErrorBoundaryProps {
    children?: ReactNode
    /**
     * Shown in place of the children after an error.
     * Defaults to a short message with a button that draws the children again.
     */
    fallback?: ReactNode | ((error: unknown, retry: () => void) => ReactNode)
    /** Adds a button to the default fallback, such as one that closes the page. */
    onBack?(): void
    onError?(error: unknown, componentStack: string | undefined): void
}

interface ErrorBoundaryState {
    error?: { value: unknown }
}

// React binds late, so the class waits for the first render
const createBoundary = () =>
    class DuskcordErrorBoundary extends Component<
        ErrorBoundaryProps,
        ErrorBoundaryState
    > {
        override state: ErrorBoundaryState = {}

        static getDerivedStateFromError = (value: unknown) => ({
            error: { value },
        })

        retry = () => this.setState({ error: undefined })

        override componentDidCatch(
            error: unknown,
            info: { componentStack?: string | null },
        ) {
            try {
                this.props.onError?.(error, info.componentStack ?? undefined)
            } catch {}
        }

        override render() {
            const { children, fallback, onBack } = this.props
            const { error } = this.state
            if (!error) return children

            if (typeof fallback === 'function')
                return fallback(error.value, this.retry)
            if (fallback !== undefined) return fallback

            return (
                <View style={{ gap: 12, padding: 16 }}>
                    <Design.Text color="text-default" variant="text-md/medium">
                        {t.somethingBroke}
                    </Design.Text>
                    <Design.Button onPress={this.retry} text={t.tryAgain} />
                    {onBack && (
                        <Design.Button
                            onPress={onBack}
                            text={t.goBack}
                            variant="secondary"
                        />
                    )}
                </View>
            )
        }
    }

let Boundary: ReturnType<typeof createBoundary> | undefined

/**
 * Keeps an error of its children from taking down the rest of the app.
 *
 * Catches errors of rendering only. An error in a press handler or a timer goes on as before.
 */
export default function ErrorBoundary(props: ErrorBoundaryProps) {
    Boundary ??= createBoundary()
    return <Boundary {...props} />
}
