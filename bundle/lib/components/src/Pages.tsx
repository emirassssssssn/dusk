import { useEffect, useMemo, useState } from 'react'
import { BackHandler, View } from 'react-native'
import { styles } from './_internal'
import ErrorBoundary from './ErrorBoundary'
import type { ReactNode } from 'react'

/** What one page can do. Does nothing anymore while another page is above it. */
export interface PageNavigation {
    /** Opens a page above this one. */
    open(create: (nav: PageNavigation) => ReactNode): void
    /** Closes this page. Does nothing on the first page. */
    back(): void
}

export interface PagesProps {
    /** Makes the first page, which stays for as long as this component does. */
    children(nav: PageNavigation): ReactNode
}

/**
 * Pages that open above each other inside one screen, such as a plugin's settings page.
 *
 * The back button of the phone closes the top page. Pages below stay as they were, with what the user typed.
 * An error in one page shows a message in place of that page only.
 */
export default function Pages({ children }: PagesProps) {
    const [pages, setPages] = useState<ReactNode[]>([])

    // The first page stays the same for as long as this is open
    const { first, goBack } = useMemo(() => {
        const createNavigation = (level: number): PageNavigation => ({
            // While the phone is busy, the same tap can come more than once
            open(create) {
                setPages(pages =>
                    pages.length === level
                        ? [...pages, create(createNavigation(level + 1))]
                        : pages,
                )
            },
            back() {
                if (level)
                    setPages(pages =>
                        pages.length === level ? pages.slice(0, -1) : pages,
                    )
            },
        })

        return {
            first: children(createNavigation(0)),
            goBack: () => setPages(pages => pages.slice(0, -1)),
        }
    }, [])

    const isFirst = !pages.length

    useEffect(() => {
        if (isFirst) return

        const { remove } = BackHandler.addEventListener(
            'hardwareBackPress',
            () => {
                goBack()
                return true
            },
        )

        return () => remove()
    }, [isFirst, goBack])

    return [first, ...pages].map((page, index) => (
        <View
            // A page keeps its level for as long as it is open
            key={index}
            style={[styles.flex, index !== pages.length && hidden]}
        >
            <ErrorBoundary onBack={index ? goBack : undefined}>
                {page}
            </ErrorBoundary>
        </View>
    ))
}

const hidden = { display: 'none' } as const
