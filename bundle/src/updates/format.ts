// Texts of days and times. Nothing here draws, so it runs in tests as it is.

/**
 * Writes a day like `2026-12-25` the way {@link language} writes days.
 * Returns the text as it is if it is no day, or if the phone can't write it.
 */
export function formatDay(day: string, language: string) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
    if (!match) return day

    // From the parts and not from the text, which would be midnight in London and the day before in the west
    const date = new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
    )
    if (Number.isNaN(date.getTime())) return day

    try {
        return date.toLocaleDateString(language, {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
        })
    } catch {
        return day
    }
}

/** Writes a moment the way {@link language} writes them. */
export function formatMoment(time: number, language: string) {
    const date = new Date(time)

    try {
        return date.toLocaleString(language, {
            dateStyle: 'medium',
            timeStyle: 'short',
        })
    } catch {
        return date.toLocaleString()
    }
}
