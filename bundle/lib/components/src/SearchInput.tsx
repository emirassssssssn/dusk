import { Design } from '@duskcord/discord/design'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { useLanguage } from '@duskcord/utils/intl/react'
import { t } from './messages'
import type { DiscordModules } from '@duskcord/discord/types'

const MagnifyingGlassIcon = lookupGeneratedIconComponent('MagnifyingGlassIcon')

export default function SearchInput(
    props: DiscordModules.Components.TextInputProps,
) {
    useLanguage()

    return (
        <Design.TextInput
            leadingIcon={MagnifyingGlassIcon}
            placeholder={t.search}
            returnKeyType="search"
            size="md"
            {...props}
        />
    )
}
