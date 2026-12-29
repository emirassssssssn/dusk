import { FluxDispatcher } from '../discord/flux'
import { define, Empty, esModule, shape } from '../metro/table'
import { ImportTrackerId } from './core'

// The bundle finds the dispatcher by its `_interceptors` and by the modules around it: the first dependency is the
// module right after it, and the fourth one depends on the two modules after itself.
export const DispatcherId = define(
    'Dispatcher',
    () => esModule({ default: FluxDispatcher }),
    {
        deps: id => [
            id + 1,
            Empty,
            Empty,
            shape(inner => [inner + 1, inner + 2]),
            Empty,
            ImportTrackerId,
        ],
    },
)
