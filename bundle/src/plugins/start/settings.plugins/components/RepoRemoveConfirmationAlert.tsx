import { Design } from '@duskcord/discord/design'
import { fill } from '@duskcord/utils/intl/react'
import { t } from '../messages'
import type { Repo } from '@duskcord/plugins/_/repositories'

const { AlertModal, AlertActionButton, Text } = Design

export default function RepoRemoveConfirmationAlert({
    repo,
    action,
}: {
    repo: Repo
    action: () => Promise<void> | void
}) {
    return (
        <AlertModal
            title={t.removeRepositoryTitle}
            content={
                <Text color="text-default">
                    {fill(t.removeRepositoryDescription, {
                        name: (
                            <Text
                                variant="text-md/semibold"
                                color="text-default"
                            >
                                {repo.name ?? repo.url}
                            </Text>
                        ),
                    })}
                </Text>
            }
            actions={
                <>
                    <AlertActionButton
                        onPress={action}
                        text={t.remove}
                        variant="destructive"
                    />
                    <AlertActionButton text={t.cancel} variant="secondary" />
                </>
            }
        />
    )
}
