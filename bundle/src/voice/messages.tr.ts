import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    cantSeeSwipeTitle: 'Bu telefonda sesten çıkılamıyor',
    cantSeeSwipe:
        "Bu telefon, uygulamanın kaydırılıp kapatıldığını Duskcord'a bildirmiyor. Bu yüzden bu ayar burada bir şey yapmaz.",
}

export default tr
