import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    resetAll: 'Varsayılana döndür',
    resetAllTitle: 'Bu ayarlar sıfırlansın mı?',
    resetAllDescription: 'Bu sayfadaki her ayar baştaki haline döner.',
    reset: 'Sıfırla',
    cancel: 'Vazgeç',
    add: 'Ekle',
    remove: 'Kaldır',
    listEmpty: 'Burada henüz bir şey yok.',
    listFull: max => `Liste en fazla ${max} giriş alır.`,
    listHasItem: 'Bu giriş listede zaten var.',
    colorInvalid: 'Bir renk #rrggbb biçimindedir.',
    decrease: 'Azalt',
    increase: 'Artır',
    chosen: count => `${count} seçili`,
    noneChosen: 'Seçili yok',

    fileNone: 'Dosya seçilmedi',
    fileChoose: 'Dosya seç',
    fileChooseOther: 'Başka bir dosya seç',
    fileWaiting: 'Dosya bekleniyor',
    fileRemove: 'Dosyayı kaldır',
    fileUnnamed: 'Dosya',
    decimalMark: ',',
    fileNoChooser: 'Bu Discord sürümü telefonun dosyalarını açamıyor.',
    fileChooserOpen: 'Dosya seçici zaten açık.',
    fileChooserFailed: 'Telefon dosya seçicisini açamadı.',
    fileUnreadable:
        'Telefon bu dosyayı okuyamadı. Dosyayı telefonun kendisine, örneğin İndirilenler klasörüne kopyalayıp oradan seç.',
    fileNoSize:
        'Telefon bu dosyanın boyutunu söylemiyor. Dosyayı telefonun kendisine, örneğin İndirilenler klasörüne kopyalayıp oradan seç.',
    fileWrongKind: name => `"${name}" bu ayarın aldığı türde bir dosya değil.`,
    fileTooBig: (name, size, max) =>
        `"${name}" ${size} boyutunda. En fazla ${max} olabilir.`,
    fileNotCopied: 'Dosya uygulamaya kopyalanamadı.',
}

export default tr
