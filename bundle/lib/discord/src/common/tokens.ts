import { lookupModule } from '@duskcord/modules/finders'
import { withProps } from '@duskcord/modules/finders/filters'
import type { Metro } from '@duskcord/modules/types'

// ../discord_common/js/packages/tokens/native.tsx
export const [Tokens, TokensModuleId] = lookupModule(withProps('RawColor')) as [
    any,
    Metro.ModuleID,
]
