import { showNotice } from '@duskcord/ui'
import { addRootLayer, removeRootLayer } from '@duskcord/ui/_'
import { Platform } from 'react-native'
import { link, relinkLink } from './instance'
import { LinkBar } from './LinkBar'
import { t } from './messages'

const BarLayerId = 'duskcord-link'
const RelinkNoticeId = 'duskcord-link-relink'

let isBarShown = false

/** Shows the bar while a link is active. A bar that fails ends the link, as no link goes on unseen. */
function updateBar() {
    const { state } = link.getStatus()
    const show =
        state === 'connecting' || state === 'checking' || state === 'linked'
    if (show === isBarShown) return

    isBarShown = show
    if (!show) {
        removeRootLayer(BarLayerId)
        return
    }
    addRootLayer(BarLayerId, LinkBar, () => {
        isBarShown = false
        link.disconnect()
    })
}

function offerRelink() {
    const status = link.getStatus()
    if (status.state !== 'closed' || !status.address) return

    showNotice({
        id: RelinkNoticeId,
        title: t.relinkTitle,
        body: t.relinkBody(status.address),
        duration: 15_000,
        buttons: [
            { text: t.relink, onPress: () => void relinkLink() },
            { text: t.cancel },
        ],
    })
}

// Only the Android loader holds the link
if (Platform.OS === 'android') {
    link.subscribe(updateBar)
    if (link.resume()) offerRelink()
}
