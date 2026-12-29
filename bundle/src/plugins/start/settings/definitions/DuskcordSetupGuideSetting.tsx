import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { ToastActionCreators } from '@duskcord/discord/actions'
import { isDefaultsOnlyBoot } from '@duskcord/plugins/_'
import { openOnboarding } from '~/onboarding/open'
import { Setting } from '../constants'
import { t } from '../messages'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordSetupGuideSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'pressable',
    IconComponent: () => <TableRowAssetIcon name="CompassIcon" />,
    useTitle: () => t.setupGuide,
    useDescription: () =>
        isDefaultsOnlyBoot ? t.unavailableInRecovery : t.setupGuideDescription,
    useIsDisabled: () => isDefaultsOnlyBoot,
    onPress: () => {
        openOnboarding()
            .then(opened => {
                if (!opened) showFailureToast(t.setupGuideMissing)
            })
            .catch(e =>
                showFailureToast(e instanceof Error ? e.message : String(e)),
            )
    },
}

function showFailureToast(reason: string) {
    ToastActionCreators.open('DUSKCORD_SETUP_GUIDE_FAILED', {
        text: t.setupGuideFailed(reason),
        variant: 'critical',
    })
}

export default DuskcordSetupGuideSetting
