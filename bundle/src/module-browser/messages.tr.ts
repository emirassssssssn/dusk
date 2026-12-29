import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    modules: 'Modüller',
    modulesDescription:
        'Uygulamanın kodunda gezin: dosyaları, neyi dışa aktardıkları ve onları neyin kullandığı',
    modulesCommand: 'Uygulamanın modüllerinde gezin',
    module: 'Modül',

    all: 'Tümü',
    loaded: 'Yüklü',
    waiting: 'Yüklenmemiş',
    failed: 'Hatalı',
    withCount: (label, count) => `${label} (${count})`,
    reading: 'Modüller okunuyor...',
    intro: 'Yola, dışa aktarılan bir ada ya da kimliğe göre ara. Gezgin yalnızca yüklü olanı okur, hiçbir şey yüklemez.',
    noMatch: 'Eşleşen modül yok.',
    moreHits: (shown, total) =>
        `${total} sonucun ${shown} tanesi gösteriliyor. Gerisini bulmak için ara.`,
    readAgain: 'Yeniden oku',
    moduleNumber: id => `Modül ${id}`,
    has: word => `${word} içeriyor`,
    stateLoaded: 'Yüklü',
    stateLoading: 'Yükleniyor',
    stateFailed: 'Hatalı',
    stateWaiting: 'Yüklenmemiş',

    notFound: 'Bu kimliğe sahip bir modül yok.',
    id: 'Kimlik',
    state: 'Durum',
    path: 'Yol',
    noPath: "Bilinmiyor. Yolunu yalnızca Discord'un kendi dosyaları bildirir.",
    skipped: 'Bulucular bu modülü atlar.',
    exports: 'Dışa aktarılanlar',
    notLoaded:
        'Henüz yüklenmedi, bu yüzden neyi dışa aktardığı bilinmiyor. Gezgin hiçbir modülü yüklemez.',
    nothingInside: 'İçinde bir şey yok.',
    unreadable: 'Bu değer okunamıyor.',
    methods: 'Yöntemler',
    more: count => `Gösterilmeyen ${count} tane daha`,
    tapToRead: 'Okumak için dokun',
    readTitle: 'Bu değer okunsun mu?',
    readDescription:
        'Okumak modülün kodunu çalıştırır. Bu, başka modülleri yükleyebilir ya da uygulamanın yaptığını değiştirebilir.',
    read: 'Oku',
    cancel: 'İptal',
    error: 'Hata',
    imports: count => `İçe aktardıkları (${count})`,
    usedBy: count => `Kullananlar (${count})`,
    copy: 'Kopyala',
    finderByPath: 'Yola göre bulucu',
    finderByPathDescription:
        'Bu modülü yoluna göre bulan, eklentide kullanılacak kod',
    finderByNames: 'Adlara göre bulucu',
    finderByNamesDescription:
        'Onu yalnızca kendi dışa aktarılanlarında olan adlarla bulan kod',
    noFinder: 'Yalnızca bu modülde olan adlar bulunamadı.',
    finderSkipped: 'Bulucular bu modülü atlar, bu yüzden onu bulamazlar.',
    copyPath: 'Yol',
    copyId: 'Kimlik',
    copyMember: 'Bu üyeye ulaşan kod',
    copied: 'Kopyalandı',
}

export default tr
