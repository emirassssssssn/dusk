import { onModuleInitialized } from '@duskcord/modules/metro/subscriptions'
import { addTextVariantStandIns } from '../text-variants'
import { getModuleWithImportedPath } from '../utils/modules/finders'

const TextModulePath = 'design/components/Text/native/Text.tsx'

type TextModule = { TextStyleSheet?: Record<string, unknown> } | undefined

// Before Discord, Duskcord or a plugin shows any text, so that all of them read the same kinds
getModuleWithImportedPath<TextModule>(TextModulePath, (exports, id) => {
    if (exports?.TextStyleSheet) addTextVariantStandIns(exports.TextStyleSheet)
    // Found while Discord was still making it
    else
        onModuleInitialized(id, (_, initialized: TextModule) => {
            if (initialized?.TextStyleSheet)
                addTextVariantStandIns(initialized.TextStyleSheet)
        })
})
