export type Unit =
    | 'second'
    | 'minute'
    | 'hour'
    | 'day'
    | 'week'
    | 'month'
    | 'year'

/** English and Turkish names, without Turkish letters. */
const UnitNames: Record<Unit, string[]> = {
    second: ['s', 'sec', 'secs', 'second', 'seconds', 'sn', 'saniye'],
    minute: ['m', 'min', 'mins', 'minute', 'minutes', 'dk', 'dakika'],
    hour: ['h', 'hr', 'hrs', 'hour', 'hours', 'sa', 'saat'],
    day: ['d', 'day', 'days', 'g', 'gun'],
    week: ['w', 'week', 'weeks', 'hafta'],
    month: ['mo', 'month', 'months', 'ay'],
    year: ['y', 'yr', 'year', 'years', 'yil'],
}

const Milliseconds = {
    second: 1000,
    minute: 60_000,
    hour: 3_600_000,
    day: 86_400_000,
    week: 604_800_000,
}

const Weekdays = [
    ['sunday', 'pazar'],
    ['monday', 'pazartesi'],
    ['tuesday', 'sali'],
    ['wednesday', 'carsamba'],
    ['thursday', 'persembe'],
    ['friday', 'cuma'],
    ['saturday', 'cumartesi'],
]

const Months = [
    ['january', 'ocak'],
    ['february', 'subat'],
    ['march', 'mart'],
    ['april', 'nisan'],
    ['may', 'mayis'],
    ['june', 'haziran'],
    ['july', 'temmuz'],
    ['august', 'agustos'],
    ['september', 'eylul'],
    ['october', 'ekim'],
    ['november', 'kasim'],
    ['december', 'aralik'],
]

const TurkishLetters = 'çğıöşü'
const LatinLetters = 'cgiosu'

/** Lowercase text without Turkish letters, so `Yarın` and `YARIN` are the same. */
export function fold(text: string): string {
    return text
        .trim()
        .replace(/İ/g, 'i')
        .toLowerCase()
        .replace(
            /[çğıöşü]/g,
            letter => LatinLetters[TurkishLetters.indexOf(letter)],
        )
}

export function findUnit(name: string): Unit | undefined {
    return (Object.keys(UnitNames) as Unit[]).find(unit =>
        UnitNames[unit].includes(name),
    )
}

export const findWeekday = (name: string) => findName(Weekdays, name)
export const findMonth = (name: string) => findName(Months, name)

/** Finds the full name, or a short one such as `fri`. */
function findName(list: string[][], name: string) {
    const exact = list.findIndex(names => names.includes(name))
    return exact === -1
        ? list.findIndex(names => names.some(full => full.startsWith(name)))
        : exact
}

/** Moves the date. False for half a month, which has no fixed length. */
export function addTo(date: Date, unit: Unit, amount: number): boolean {
    if (unit !== 'month' && unit !== 'year') {
        date.setTime(date.getTime() + amount * Milliseconds[unit])
        return true
    }

    if (!Number.isInteger(amount)) return false

    const day = date.getDate()
    date.setMonth(date.getMonth() + amount * (unit === 'year' ? 12 : 1))
    // January 31 plus a month is the last day of February
    if (date.getDate() !== day) date.setDate(0)
    return true
}
