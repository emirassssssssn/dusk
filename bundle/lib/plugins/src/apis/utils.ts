import * as UtilsBitset from '@duskcord/utils/bitset'
import * as UtilsCallback from '@duskcord/utils/callback'
import defer * as UtilsDiscord from '@duskcord/utils/discord'
import * as UtilsError from '@duskcord/utils/error'
import * as UtilsIntl from '@duskcord/utils/intl'
import * as UtilsIntlReact from '@duskcord/utils/intl/react'
import * as UtilsModulesLazy from '@duskcord/utils/modules/lazy'
import * as UtilsObject from '@duskcord/utils/object'
import * as UtilsPromise from '@duskcord/utils/promise'
import * as UtilsProxy from '@duskcord/utils/proxy'
import * as UtilsReact from '@duskcord/utils/react'
import * as UtilsTree from '@duskcord/utils/tree'
import { guardIndexInitialized } from '.'
import type { PluginApiUtils } from '@duskcord/utils/types'

export const utils = UtilsObject.defineLazyProperties(
    {
        bitset: UtilsBitset,
        callback: UtilsCallback,
        error: UtilsError,
        intl: UtilsIntl,
        intlReact: UtilsIntlReact,
        modules: { lazy: UtilsModulesLazy },
        object: UtilsObject,
        promise: UtilsPromise,
        proxy: UtilsProxy,
        tree: UtilsTree,
        react: UtilsReact,
    } as PluginApiUtils,
    {
        discord: () => {
            guardIndexInitialized('utils.discord')
            return UtilsDiscord
        },
    },
)
