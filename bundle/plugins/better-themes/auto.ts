/**
 * Automatic themes: one for the day, and one for the night.
 *
 * Only the clock decides. The dark mode of the phone isn't used, as Discord sets it to its own theme.
 */

export type Period = 'day' | 'night'

export interface AutoThemes {
    /** The theme for each part of the day. Nothing is Discord's own look. */
    day: string | null
    night: string | null
    /** When each part starts, in minutes after midnight. */
    dayStart: number
    nightStart: number
    /** The part of the day that a theme was last chosen for. Another choice of the user stays until the next one. */
    last?: Period
}

export const MinutesOfDay = 24 * 60

export const DefaultAuto: AutoThemes = {
    day: null,
    night: null,
    dayStart: 7 * 60,
    nightStart: 20 * 60,
}

/** The time of the phone, in minutes after midnight. */
export const getMinutes = (date = new Date()) =>
    date.getHours() * 60 + date.getMinutes()

/** Which part of the day it is at a time. */
export function getPeriod(
    { dayStart, nightStart }: Pick<AutoThemes, 'dayStart' | 'nightStart'>,
    minutes: number,
): Period {
    if (dayStart === nightStart) return 'day'
    return dayStart < nightStart
        ? minutes >= dayStart && minutes < nightStart
            ? 'day'
            : 'night'
        : minutes >= nightStart && minutes < dayStart
          ? 'night'
          : 'day'
}

/** How many minutes it takes until the other part of the day starts. */
export function getMinutesToChange(
    auto: Pick<AutoThemes, 'dayStart' | 'nightStart'>,
    minutes: number,
): number {
    if (auto.dayStart === auto.nightStart) return MinutesOfDay
    const next =
        getPeriod(auto, minutes) === 'day' ? auto.nightStart : auto.dayStart
    return (next - minutes + MinutesOfDay) % MinutesOfDay || MinutesOfDay
}

/** `07:30` for 450. */
export const showTime = (minutes: number) =>
    `${`${Math.floor(minutes / 60)}`.padStart(2, '0')}:${`${minutes % 60}`.padStart(2, '0')}`

const isTime = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < MinutesOfDay

/** Takes what makes sense from a file. */
export function readAuto(
    value: unknown,
    isTheme: (id: unknown) => id is string,
): AutoThemes | undefined {
    if (typeof value !== 'object' || value === null) return
    const { day, night, dayStart, nightStart, last } = value as Record<
        string,
        unknown
    >
    const auto: AutoThemes = {
        day: isTheme(day) ? day : null,
        night: isTheme(night) ? night : null,
        dayStart: isTime(dayStart) ? dayStart : DefaultAuto.dayStart,
        nightStart: isTime(nightStart) ? nightStart : DefaultAuto.nightStart,
    }
    if (last === 'day' || last === 'night') auto.last = last
    return auto
}
