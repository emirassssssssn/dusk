import { showAlert } from '@duskcord/ui'
import { addRootLayer, canShowRootLayers } from '@duskcord/ui/_'
import { Keyboard } from 'react-native'
import { getFabricUi } from './hit'
import InspectorLayer from './InspectorLayer'
import { t } from './messages'
import { getInspectorMode, InspectorLayerId, setInspectorMode } from './state'

export { stopInspector } from './state'

/**
 * Why the inspector can't start:
 * - `architecture`: the app runs without React Native's new architecture, which finds parts on screen.
 * - `root`: Duskcord's part next to the root of the app is missing, so nothing can draw above the screens.
 */
export type InspectorProblem = 'architecture' | 'root'

/** Starts picking a part. Returns why it can't, or `null`. */
export function startInspector(): InspectorProblem | null {
    if (!getFabricUi()) return 'architecture'
    if (!canShowRootLayers()) return 'root'

    const isOn = getInspectorMode() !== 'off'
    setInspectorMode('picking')
    if (!isOn)
        addRootLayer(InspectorLayerId, InspectorLayer, () =>
            setInspectorMode('off'),
        )

    return null
}

/** Starts the inspector, or tells the user why it can't. The keyboard closes, as it would hide the screen. */
export function openInspector() {
    const problem = startInspector()
    if (!problem) {
        Keyboard.dismiss()
        return
    }

    showAlert({
        title: t.inspector,
        content: problem === 'architecture' ? t.needsArchitecture : t.needsRoot,
    })
}
