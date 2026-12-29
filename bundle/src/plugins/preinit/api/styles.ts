import { describeSheetErrorAt } from '~/styles/labels'
import {
    addStyleSheet,
    removeStyleSheet,
    removeStyleSheets,
} from '~/styles/store'
import type { InitPluginApi } from '@duskcord/plugins/types'

/** Problems listed in the log, past which the rest are counted */
const MaxLoggedProblems = 10

export function init({ decorate }: InitPluginApi) {
    decorate(({ api, manifest: { id, name } }) => {
        // Keys of all plugins share one list of sheets
        const sheetId = (key = '') => `${id}/${key}`
        const added = new Set<string>()
        let isStopped = false

        // One for all sheets, so a plugin that adds often piles nothing up
        api.cleanup(() => {
            isStopped = true
            removeStyleSheets(added)
            added.clear()
        })

        api.styles = {
            add(rules, key) {
                // Nothing would take the sheet away again
                if (isStopped) {
                    api.logger.warn(
                        `Styles${key ? ` "${key}"` : ''} were added after the plugin stopped, and don't apply.`,
                    )
                    return () => {}
                }

                const { sheet, remove } = addStyleSheet(
                    sheetId(key),
                    name,
                    String(rules),
                )
                added.add(sheet.id)

                const { errors } = sheet.compiled
                if (errors.length) {
                    const lines = errors
                        .slice(0, MaxLoggedProblems)
                        .map(describeSheetErrorAt)
                    if (errors.length > MaxLoggedProblems)
                        lines.push(`+${errors.length - MaxLoggedProblems}`)
                    api.logger.warn(
                        `Problems in the styles${key ? ` "${key}"` : ''}:\n${lines.join('\n')}`,
                    )
                }

                return remove
            },
            remove(key) {
                removeStyleSheet(sheetId(key))
            },
        }
    })
}
