import { useEffect, useState } from 'react'

/** Seconds until a countdown ends, 0 without one. Draws again while it runs. */
export function useSecondsLeft(endsAt: number | null) {
    const [now, setNow] = useState(Date.now)

    useEffect(() => {
        if (endsAt === null) return
        setNow(Date.now())
        const timer = setInterval(() => setNow(Date.now()), 250)
        return () => clearInterval(timer)
    }, [endsAt])

    return endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - now) / 1000))
}
