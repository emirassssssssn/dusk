import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    noTheme: 'Metinde tema yok.',
    tooLong: 'Metin bir tema için çok uzun.',
    tooBig: max =>
        `Tema çok uzun. Bir tema JSON olarak en fazla ${max} karakter olabilir.`,
    notJson: 'Bu bir tema değil. Tema, JSON metnidir.',
    notObject: 'Tema bir nesne olmalıdır.',
    needsNewer: "Bu tema Duskcord'un daha yeni bir sürümünü gerektiriyor.",
    format: newest => `"format" 1 ile ${newest} arası bir sayı olmalıdır.`,
    needsFormat2: key => `"${key}" için "format": 2 gerekir.`,
    id: '"id" yalnızca küçük harf, rakam ve tekli tire içerebilir.',
    version: '"version" "1.0.0" gibi görünmelidir.',
    base: bases => `"base" şunlardan biri olmalıdır: ${bases}.`,
    noColors: 'Temada renk yok.',
    noColorsOrStyles: 'Temada renk de stil de yok.',
    text: key => `"${key}" bir metin olmalıdır.`,
    maxLength: (key, maxLength) =>
        `"${key}" en çok ${maxLength} karakter olabilir.`,
    paletteObject: '"palette" bir nesne olmalıdır.',
    seeThrough: key => `"palette.${key}" saydam olamaz.`,
    object: key => `"${key}" bir nesne olmalıdır.`,
    colorName: (name, key) => `"${key}" içindeki "${name}" bir renk adı değil.`,
    color: where => `"${where}" "#1e2030" gibi bir renk olmalıdır.`,
    builtInId: id => `Duskcord'da "${id}" kimliğine sahip bir tema zaten var.`,
    tryAfterNormalStart:
        'Kurtarma modu tema göstermez, bu yüzden eklediğin bir tema ancak normal bir başlangıçtan sonra seçilebilir.',
    updateAfterNormalStart:
        'Kurtarma modu tema göstermez, bu yüzden açık olan tema ancak normal bir başlangıçtan sonra güncellenebilir.',
    notActive: 'Yalnızca açık olan temanın ayarları değiştirilebilir.',
    keepFirst:
        'Önce görünen temayı koru ya da öncekine dön, sonra yeniden dene.',
    list: key => `"${key}" bir liste olmalıdır.`,
    tooMany: (key, max) => `"${key}" en fazla ${max} öğe içerebilir.`,
    settingId: where =>
        `"${where}.id" yalnızca küçük harf, rakam ve tire içerebilir ve bir harfle başlamalıdır.`,
    sameSetting: id => `İki ayarın kimliği aynı: "${id}".`,
    settingColor: where => `"${where}.default" saydam olamaz.`,
    settingNumber: (where, max) =>
        `"${where}" için "max" değerinden küçük bir "min", ikisinin arasında bir "default" ve 0'dan büyük bir "step" gerekir; hepsi -${max} ile ${max} arasında olmalıdır.`,
    settingSteps: where =>
        `"${where}.max" ve "${where}.default", "min" değerinden tam sayıda adım uzakta olmalı; yoksa kaydırıcı onlara ulaşamaz.`,
    settingUnit: (where, units) =>
        `"${where}.unit" şunlardan biri olmalıdır: ${units}.`,
    settingToggle: where => `"${where}.default" true ya da false olmalıdır.`,
    settingDefault: where =>
        `"${where}.default" seçeneklerinden birinin değeri olmalıdır.`,
    settingType: where =>
        `"${where}.type" color, number, toggle ya da select olmalıdır.`,
    settingOptions: (where, max) =>
        `"${where}.options" 2 ile ${max} arası seçenekten oluşan bir liste olmalıdır.`,
    optionValue: where =>
        `"${where}.value" yalnızca küçük harf, rakam ve tire içerebilir.`,
    sameOption: (where, value) =>
        `"${where}" ayarının iki seçeneğinin değeri aynı: "${value}".`,
    tags: max =>
        `"tags" küçük harf, rakam ve tireden oluşan en fazla ${max} sözcüklük bir liste olmalıdır.`,
    noColorSetting: (where, id) =>
        `"${where}" --${id} kullanıyor ama temada bu kimlikte bir renk ayarı yok.`,
}

export default tr

/**
 * Descriptions of the themes in `builtin.ts`, by their English text.
 * `tests/messages.test.ts` fails for a description that is missing here.
 */
export const descriptionsTr: Record<string, string> = {
    'Lavender on a dusk sky, like the logo':
        'Alacakaranlık göğünde lavanta, logodaki gibi',
    'Dark blue with a bright teal': 'Parlak turkuazlı koyu mavi',
    'The sky right after sunset': 'Gün batımından hemen sonraki gökyüzü',
    'A quiet forest green': 'Sakin bir orman yeşili',
    'Warm brown with glowing orange': 'Parlayan turuncuyla sıcak kahverengi',
    'Dark plum with pink blossoms': 'Pembe çiçekli koyu mürdüm',
    'Pure black for OLED screens, with mint':
        'OLED ekranlar için saf siyah, nane yeşiliyle',
    'Light and warm, like a book': 'Açık ve sıcak, bir kitap gibi',
    'Light and cool, like a winter morning':
        'Açık ve serin, bir kış sabahı gibi',
}
