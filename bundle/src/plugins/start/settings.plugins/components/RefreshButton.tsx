import { getAssetIdByName } from '@duskcord/assets'
import { Design } from '@duskcord/discord/design'
import { t } from '../messages'

const { Button } = Design

const RetryIcon = getAssetIdByName('RetryIcon', 'png')!

export default function RefreshButton({
    loading,
    onPress,
}: {
    loading: boolean
    onPress: () => void
}) {
    return (
        <Button
            size="sm"
            variant="secondary"
            icon={RetryIcon}
            text={t.refresh}
            loading={loading}
            disabled={loading}
            onPress={onPress}
        />
    )
}
