import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    commandFailed: (name, reason) => `/${name} komutu çalışmadı: ${reason}`,
}

export default tr
