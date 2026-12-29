import { Design } from '@duskcord/discord/design'
import { fill } from '@duskcord/utils/intl/react'
import { translatePlugin } from '~/plugins/messages'
import { t } from '../messages'
import type { AnyPlugin } from '@duskcord/plugins/_'

const { AlertModal, AlertActionButton, Text, TableRowGroup, TableRow } = Design

export default function PluginMissingDependenciesAlert({
    plugin,
    dependencies,
    action,
}: {
    plugin: AnyPlugin
    /** The missing required dependencies: id + the declared version range. */
    dependencies: { id: string; range: string }[]
    action: () => unknown
}) {
    return (
        <AlertModal
            title={t.missingDependenciesTitle}
            content={
                <Text color="text-default">
                    {fill(t.missingDependenciesDescription, {
                        name: (
                            <Text
                                variant="text-md/semibold"
                                color="text-default"
                            >
                                {translatePlugin(plugin.manifest.name)}
                            </Text>
                        ),
                    })}
                </Text>
            }
            extraContent={
                <TableRowGroup>
                    {dependencies.map(dep => (
                        <TableRow
                            key={dep.id}
                            label={dep.id}
                            subLabel={t.requiresVersion(dep.range)}
                        />
                    ))}
                </TableRowGroup>
            }
            actions={
                <>
                    <AlertActionButton
                        text={t.searchForPlugins}
                        variant="primary"
                        onPress={action}
                    />
                    <AlertActionButton text={t.cancel} variant="secondary" />
                </>
            }
        />
    )
}
