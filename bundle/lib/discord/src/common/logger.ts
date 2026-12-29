import { lookupModule } from '@duskcord/modules/finders'
import { withName } from '@duskcord/modules/finders/filters'
import type { DiscordModules } from '@duskcord/discord/types'
import type { Metro } from '@duskcord/modules/types'

// ../discord_common/js/packages/logger/Logger.tsx
export const [Logger, LoggerModuleId] = lookupModule(
    withName<typeof DiscordModules.Logger>('Logger'),
) as [typeof DiscordModules.Logger, Metro.ModuleID]
