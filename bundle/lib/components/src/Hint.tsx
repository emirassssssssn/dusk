import { Design } from '@duskcord/discord/design'
import type { ReactNode } from 'react'

/** Small muted text that explains the part above or below it. */
export default function Hint({ children }: { children?: ReactNode }) {
    return (
        <Design.Text color="text-muted" variant="text-sm/medium">
            {children}
        </Design.Text>
    )
}
