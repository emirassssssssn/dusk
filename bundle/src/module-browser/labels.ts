import { t } from './messages'
import type { ModuleState } from './registry'

export const StateLabels: Record<ModuleState, () => string> = {
    loaded: () => t.stateLoaded,
    loading: () => t.stateLoading,
    failed: () => t.stateFailed,
    waiting: () => t.stateWaiting,
}
