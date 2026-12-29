import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    inspector: 'Öğe denetçisi',
    inspectorDescription:
        'Ekranda bir parçaya dokun, adını, stilini ve özelliklerini gör',
    inspectCommand: 'Ekrandaki bir parçayı incele',

    pickHint:
        'Ekranda bir parçaya dokun. Seçmek için parmağını kaydır, sonra bırak.',
    nothingHere: 'Burada incelenecek bir şey yok.',
    cancel: 'İptal',

    parent: 'Üst parça',
    copy: 'Kopyala',
    pick: 'Başka bir parça seç',
    shrink: 'Paneli gizle',
    expand: 'Paneli göster',
    close: 'Denetçiyi kapat',
    style: 'Stil',
    props: 'Özellikler',
    layout: 'Yerleşim',
    styleFrom: name =>
        `Kendi stili yok. Bu, içindeki ${name} parçasının stili.`,
    noStyle: 'Stil yok.',
    noProps: 'Özellik yok.',
    notMeasured: 'Ölçülemedi',
    openModule: 'Onu dışa aktaran modülü açar',
    copied: 'Ayrıntılar kopyalandı',
    kindHost: 'Yerel parça',
    kindFunction: 'İşlev bileşeni',
    kindClass: 'Sınıf bileşeni',
    kindForwardRef: 'forwardRef',
    kindMemo: 'memo',
    kindContext: 'Bağlam',
    kindOther: 'React parçası',

    needsArchitecture:
        "Öğe denetçisi React Native'in yeni mimarisini gerektirir, Discord'un bu sürümü onu kullanmıyor.",
    needsRoot:
        "Öğe denetçisi Discord'un bu sürümünde ekranın üstüne çizemiyor. Uygulamayı yeniden başlatıp tekrar dene.",
}

export default tr
