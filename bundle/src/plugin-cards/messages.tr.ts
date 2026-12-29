import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    header: 'DUSKCORD EKLENTİSİ',
    subtitle: (version, author) =>
        author ? `Sürüm ${version}, ${author}` : `Sürüm ${version}`,
    install: 'Kur',
    update: 'Güncelle',
    open: 'Aç',

    openFailed: reason => `Eklenti açılamadı. ${reason}`,
    noLongerOffered: 'Açık depolarından hiçbiri artık bu eklentiyi sunmuyor.',
}

export default tr
