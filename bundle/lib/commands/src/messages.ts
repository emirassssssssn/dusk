import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    commandFailed: (name: string, reason: string) =>
        `The command /${name} didn't work: ${reason}`,
}

export const t = defineMessages(en, { tr })
