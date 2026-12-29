import { AlertActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { useRef, useState } from 'react'
import { uniqueKey } from './keys'
import { t } from './messages'
import type { ReactNode } from 'react'

export type AlertButtonKind = 'primary' | 'secondary' | 'danger'

export interface AlertButton {
    text: string
    /** Defaults to `primary` for the first button and `secondary` for the others. */
    kind?: AlertButtonKind
    /** Runs before the alert closes. The button shows a spinner while a returned promise is open. */
    onPress?(): unknown
}

export interface AlertOptions {
    /** Alerts with the same key replace each other. */
    key?: string
    title: string
    content?: ReactNode
    /** Defaults to one OK button. */
    buttons?: AlertButton[]
    /**
     * Whether a tap outside of the alert closes it.
     * @default true
     */
    isDismissable?: boolean
    /** Runs when the alert closes, in whatever way. */
    onDismiss?(): void
}

const Variants = {
    primary: 'primary',
    secondary: 'secondary',
    danger: 'destructive',
} as const

/**
 * Shows an alert, the small window in the middle of the screen.
 *
 * @returns The key of the alert, for {@link dismissAlert}.
 */
export function showAlert({
    key = uniqueKey('alert'),
    title,
    content,
    buttons,
    isDismissable,
    onDismiss,
}: AlertOptions): string {
    const list = buttons?.length ? buttons : [{ text: t.ok }]

    AlertActionCreators.openAlert(
        key,
        <Design.AlertModal
            title={title}
            content={content}
            actions={list.map((button: AlertButton, index) => (
                <Design.AlertActionButton
                    // Buttons of one alert never change places
                    key={index}
                    text={button.text}
                    variant={
                        Variants[
                            button.kind ?? (index ? 'secondary' : 'primary')
                        ]
                    }
                    onPress={button.onPress && (() => button.onPress!())}
                />
            ))}
        />,
        onDismiss,
        isDismissable === undefined
            ? undefined
            : { dismissable: isDismissable },
    )

    return key
}

/** Closes the alert with this key. */
export function dismissAlert(key: string) {
    try {
        AlertActionCreators.dismissAlert(key)
    } catch {}
}

export interface ConfirmOptions {
    key?: string
    title: string
    content?: ReactNode
    /** @default 'Confirm' */
    confirmText?: string
    /** @default 'Cancel' */
    cancelText?: string
    /** Marks the confirm button as one that deletes or can't be undone. */
    isDangerous?: boolean
}

/**
 * Asks a question with two buttons.
 *
 * @returns Whether the user pressed the confirm button. A closed alert counts as no.
 */
export function confirm({
    key = uniqueKey('confirm'),
    title,
    content,
    confirmText,
    cancelText,
    isDangerous,
}: ConfirmOptions): Promise<boolean> {
    return new Promise(resolve => {
        let isAnswered = false
        const answer = (value: boolean) => {
            if (isAnswered) return
            isAnswered = true
            resolve(value)
        }

        AlertActionCreators.openAlert(
            key,
            <Design.AlertModal
                title={title}
                content={content}
                actions={
                    <>
                        <Design.AlertActionButton
                            text={confirmText ?? t.confirm}
                            variant={isDangerous ? 'destructive' : 'primary'}
                            onPress={() => answer(true)}
                        />
                        <Design.AlertActionButton
                            text={cancelText ?? t.cancel}
                            variant="secondary"
                            onPress={() => answer(false)}
                        />
                    </>
                }
            />,
            () => answer(false),
        )
    })
}

export interface PromptOptions {
    key?: string
    title: string
    content?: ReactNode
    /** Text in the field at the start. */
    initialValue?: string
    placeholder?: string
    maxLength?: number
    /** Hides the typed text, as for a password. */
    isSecret?: boolean
    /** @default 'OK' */
    confirmText?: string
    /** @default 'Cancel' */
    cancelText?: string
    /**
     * Checks the text before the alert closes.
     *
     * @returns What is wrong with the text, shown below the field, or nothing if the text is fine.
     */
    validate?(value: string): string | undefined | void
}

/**
 * Asks for a line of text.
 *
 * @returns The text, or `undefined` if the user closed the alert.
 */
export function prompt(options: PromptOptions): Promise<string | undefined> {
    const key = options.key ?? uniqueKey('prompt')

    return new Promise(resolve => {
        let isAnswered = false
        const answer = (value: string | undefined) => {
            if (isAnswered) return
            isAnswered = true
            resolve(value)
        }

        AlertActionCreators.openAlert(
            key,
            <PromptAlert
                options={options}
                onSubmit={value => {
                    answer(value)
                    dismissAlert(key)
                }}
            />,
            () => answer(undefined),
        )
    })
}

function PromptAlert({
    options: {
        title,
        content,
        initialValue = '',
        placeholder,
        maxLength,
        isSecret,
        confirmText,
        cancelText,
        validate,
    },
    onSubmit,
}: {
    options: PromptOptions
    onSubmit(value: string): void
}) {
    // The field keeps its own text, as a controlled Discord field loses letters typed fast
    const value = useRef(initialValue)
    const [problem, setProblem] = useState<string>()

    const submit = () => {
        const found = validate?.(value.current)
        if (found) setProblem(found)
        else onSubmit(value.current)
    }

    return (
        <Design.AlertModal
            title={title}
            content={content}
            extraContent={
                <Design.TextInput
                    autoFocus
                    defaultValue={initialValue}
                    placeholder={placeholder}
                    maxLength={maxLength}
                    secureTextEntry={isSecret}
                    status={problem ? 'error' : 'default'}
                    errorMessage={problem}
                    returnKeyType="done"
                    onChange={text => {
                        value.current = text
                        if (problem) setProblem(undefined)
                    }}
                />
            }
            actions={
                <>
                    <Design.Button
                        text={confirmText ?? t.ok}
                        variant="primary"
                        onPress={submit}
                    />
                    <Design.AlertActionButton
                        text={cancelText ?? t.cancel}
                        variant="secondary"
                    />
                </>
            }
        />
    )
}
