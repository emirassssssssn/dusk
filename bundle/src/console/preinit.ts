import { installHookCapture } from './capture'
import { recordHookLog } from './state'
import type { HookTarget } from './capture'

installHookCapture(globalThis as HookTarget, recordHookLog)
