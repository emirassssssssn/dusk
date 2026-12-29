import { lookupModule } from '@duskcord/modules/finders'
import { withDependencies, withProps } from '@duskcord/modules/finders/filters'
import type { DiscordModules } from '@duskcord/discord/types'

const { partial, relative } = withDependencies

export const [Constants, ConstantsModuleId] = lookupModule(
    withProps<DiscordModules.Constants>('ME')
        .and(
            withDependencies(
                partial([
                    null,
                    relative.withDependencies(partial([relative(2, true)]), 1),
                ]),
            ),
        )
        .keyAs('duskcord.discord.common.Constants'),
)
