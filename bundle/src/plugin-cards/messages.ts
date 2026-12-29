import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // In capitals, like the headers of Discord's own cards
    header: 'DUSKCORD PLUGIN',
    subtitle: (version: string, author: string) =>
        author ? `Version ${version} by ${author}` : `Version ${version}`,
    install: 'Install',
    update: 'Update',
    open: 'Open',

    openFailed: (reason: string) => `Couldn't open the plugin. ${reason}`,
    noLongerOffered:
        'None of your repositories that are turned on offers this plugin anymore.',
}

export const t = defineMessages(en, { tr })
