import { getModules } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import { beforeJSX } from '@duskcord/react/jsx-runtime'
import { cloneElement, createContext, useContext, useMemo } from 'react'
import DuskcordBadge from '~assets/DuskcordBadge'
import DuskcordBadgeLight from '~assets/DuskcordBadgeLight'
import { replaceElements } from './utils'
import type { Context, FC, ReactNode } from 'react'

interface ProfileBadgeRowsProps {
    userId: string
    badges: { id: string; description: string; icon: string }[]
    /** Only given if the user chose which badges to show first. */
    catalogBadges?: { badge_id: string; name: string }[] | null
}

type Theme = { theme?: string } | null

const DeveloperIds = new Set(['1567631979036549204', '1237835085206650953'])

const BadgeId = 'duskcord_dev'
/** Discord shows this in a toast when the badge is pressed. */
const BadgeLabel = 'duskcord dev'

const DevBadge = { id: BadgeId, description: BadgeLabel, icon: '' }
const DevCatalogBadge = { badge_id: BadgeId, name: BadgeLabel }

let ThemeContext: Context<Theme> = createContext<Theme>(null)

getModules(
    withProps<{ ThemeContext: Context<Theme>; useThemeContext: unknown }>(
        'ThemeContext',
        'useThemeContext',
    ),
    exports => {
        ThemeContext = exports.ThemeContext
    },
    { max: 1 },
)

// modules/user_profile/native/UserProfilePrimaryInfo.tsx
getModules(
    withProps<{ ProfileBadgeRows: FC<ProfileBadgeRowsProps> }>(
        'ProfileBadgeRows',
    ),
    ({ ProfileBadgeRows }) => {
        // Called directly below, which only works for function components
        if (typeof ProfileBadgeRows !== 'function') return

        const DevProfileBadgeRows: FC<ProfileBadgeRowsProps> = props => {
            const { badges, catalogBadges } = props
            const light = useContext(ThemeContext)?.theme === 'light'

            // First, as Discord hides the last ones if there are too many
            const withDev = useMemo(
                () => [DevBadge, ...(badges ?? [])],
                [badges],
            )
            const catalogWithDev = useMemo(
                () => catalogBadges && [DevCatalogBadge, ...catalogBadges],
                [catalogBadges],
            )

            const rendered = ProfileBadgeRows({
                ...props,
                badges: withDev,
                catalogBadges: catalogWithDev,
            })

            return replaceElements(rendered as ReactNode, element =>
                element.props.id === BadgeId
                    ? cloneElement(element, {
                          source: light ? DuskcordBadgeLight : DuskcordBadge,
                          label: BadgeLabel,
                          catalogBadge: undefined,
                          showToastOnPress: true,
                      })
                    : undefined,
            )
        }

        beforeJSX(ProfileBadgeRows, args => {
            const [type, props, key] = args
            return type === ProfileBadgeRows && DeveloperIds.has(props.userId)
                ? [DevProfileBadgeRows, props, key]
                : args
        })
    },
    { max: 1 },
)
