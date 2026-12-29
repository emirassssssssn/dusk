import { getErrorStack } from '@duskcord/utils/error'
import { recordFatalError } from '../console/state'
import { recordCrash } from './native'
import { runningPlugins } from './plugins'
import { describeError, installCrashRecorder } from './recorder'
import type { ErrorUtilsLike } from './recorder'

const utils = (globalThis as { ErrorUtils?: Partial<ErrorUtilsLike> })
    .ErrorUtils

// Only React Native's ErrorUtils has these, the early one in ~index doesn't
if (
    typeof utils?.getGlobalHandler === 'function' &&
    typeof utils.setGlobalHandler === 'function'
)
    installCrashRecorder(utils as ErrorUtilsLike, error => {
        try {
            const { type, message } = describeError(error)
            recordCrash(type, message, getErrorStack(error), runningPlugins())
        } finally {
            // After the crash log, which matters more
            recordFatalError(error)
        }
    })
