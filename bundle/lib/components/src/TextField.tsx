import { Design } from '@duskcord/discord/design'
import { useEffect, useRef, useState } from 'react'

export interface TextFieldProps {
    label?: string
    value: string
    onChange(value: string): void
    placeholder?: string
    /** Smaller text below the field. */
    description?: string
    /** What is wrong with the text. Shows in place of the description, and marks the field. */
    error?: string
    maxLength?: number
    /** Hides the typed text, as for a password. */
    isSecret?: boolean
    /** Lets the text take more than one line. */
    isMultiline?: boolean
    isDisabled?: boolean
}

/** Part of the length from which the field shows how many letters are left. */
const CounterFrom = 0.75

/**
 * A text field that keeps what the user types.
 *
 * It starts with `value`, and then only tells about changes. A field that gets each letter back moves the cursor
 * on some phones. A `value` that changes from the outside, such as a reset, starts the field again with that text.
 */
export default function TextField({
    label,
    value,
    onChange,
    placeholder,
    description,
    error,
    maxLength,
    isSecret,
    isMultiline,
    isDisabled,
}: TextFieldProps) {
    const typed = useRef(value)
    const [round, setRound] = useState(0)

    useEffect(() => {
        if (value === typed.current) return
        typed.current = value
        setRound(round => round + 1)
    }, [value])

    const change = (text: string) => {
        typed.current = text
        onChange(text)
    }

    const Field = isMultiline ? Design.TextArea : Design.TextInput

    return (
        <Field
            key={round}
            defaultValue={typed.current}
            description={error ? undefined : description}
            errorMessage={error}
            isClearable={!isMultiline}
            isDisabled={isDisabled}
            label={label}
            maxLength={maxLength}
            onChange={change}
            onClear={() => change('')}
            placeholder={placeholder}
            secureTextEntry={isSecret}
            status={error ? 'error' : 'default'}
            trailingText={
                maxLength && value.length > maxLength * CounterFrom
                    ? `${value.length}/${maxLength}`
                    : undefined
            }
        />
    )
}
