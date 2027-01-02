import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    styles: 'Stiller',
    stylesDescription:
        'Uygulamanın parçalarının görünüşünü CSS benzeri kurallarla değiştir',
    stylesCommand: 'Stilleri açar, ya da açıp kapatır',
    actionOption: 'Ne yapılsın',
    actionOpen: 'Sayfayı aç',
    actionOff: 'Stilleri kapat',
    actionOn: 'Stilleri aç',
    turnedOff: 'Stiller kapatıldı.',
    turnedOn: 'Stiller açıldı.',
    tapKeep: "Yeniden başlatınca da kalması için Kaydet'e dokun.",
    recoveryOn:
        'Kurtarma modunda stiller kapalı kalır. Normal açılıştan sonra açabilirsin.',

    intro: 'Kurallar uygulamanın parçalarını seçer ve görünüşlerini değiştirir: boşluk, köşe, boyut, renk, ya da gizleme. Değişiklik hemen görünür, üstteki çubuk onu kaydeder.',
    introNoBar:
        "Kurallar uygulamanın parçalarını seçer ve görünüşlerini değiştirir: boşluk, köşe, boyut, renk, ya da gizleme. Değişiklik hemen görünür. Yeniden başlatınca da kalması için kuralların altındaki Kaydet'e dokun.",
    enabled: 'Stilleri kullan',
    enabledDescription: 'Kapalıyken Discord her zamanki gibi görünür.',
    recovery:
        'Kurtarma modunda stiller kapalı. Kurallarını burada yine de düzeltebilirsin, normal açılıştan sonra açana kadar kapalı kalırlar.',
    rules: 'Kuralların',
    ruleCount: (view, message) =>
        `${view} parça kuralı, ${message} mesaj kuralı`,
    pickPart: 'Öğe seç',
    addExample: 'Örnek ekle',
    copy: 'Kopyala',
    paste: 'Yapıştır',
    clear: 'Temizle',
    copied: 'Kurallar kopyalandı',
    pasteEmpty: 'Yapıştırılacak metin yok.',
    clearTitle: 'Tüm kurallar silinsin mi?',
    clearBody: 'Kaydedene kadar üstteki çubuk bunu yine geri alabilir.',
    clearBodyNoBar:
        'Kaydedene kadar kuralların altındaki Geri al onları yine getirir.',
    cancel: 'Vazgeç',
    problems: 'Sorunlar',
    problemAt: (line, column, text) =>
        `Satır ${line}, sütun ${column}: ${text}`,
    moreProblems: count => `Ve ${count} sorun daha`,
    otherSheets: 'Temanın ve eklentilerin stilleri',
    rulesLeftOut: (count, max) =>
        `En fazla ${max} kural uygulandığı için temanın ya da eklentilerin ${count} kuralı dışarıda kaldı.`,
    pluginSheet: (rules, problems) =>
        problems ? `${rules} kural, ${problems} sorun` : `${rules} kural`,
    themeSheet: (rules, problems) =>
        problems
            ? `Tema: ${rules} kural, ${problems} sorun`
            : `Tema: ${rules} kural`,

    exampleOwn: 'Kendi mesajların, hafif bir arka planla',
    exampleMentioned: 'Senden bahseden mesajlar, yanda sarı bir çizgiyle',
    exampleBots: 'Botların adları, markanın renginde',
    exampleGift: 'Mesaj kutusundaki hediye düğmesi, gizli',

    howTo: 'Kurallar nasıl yazılır',
    howToParts:
        'Bir öğe seç. Kural onun adıyla başlar, örneğin ChannelHeader. Tek başına bir ad o türden her parçayı alır. Arada boşluk olan iki ad, ilkinin içindeki ikinciyi alır.',
    howToProps:
        '{ } içine her özelliği, iki nokta ve değeri yaz, sonuna noktalı virgül koy. Boyutlar piksel cinsindendir, örneğin 8 ya da 8px.',
    howToAttributes:
        '[ ] parçayı özelliklerine göre seçer, örneğin [accessibilityLabel="Search"]. [user.id=@me] senin kendi kimliğin demektir.',
    howToMessages:
        'message kuralları sohbetteki mesajları değiştirir: background, border-left-color, color, link-color, name-color, timestamp-color ve attachment-opacity. Ardına :self, :mentioned, :bot, [author="ID"], [channel="ID"] ya da [guild="ID"] ekle.',
    howToColors:
        'Renkler: #5865f2, red, rgb(), hsl(), ya da temanın bir rengi için theme(TEXT_MUTED). theme(TEXT_MUTED, 50%) rengin saydamlığının yarısını alır.',

    status: 'Durum',
    hookReady: "React Native'e bağlı",
    hookWaiting: 'React Native bekleniyor',
    hookMissing:
        "Bu uygulamada React Native'in yeni mimarisi yok, bu yüzden yalnızca mesaj kuralları çalışır.",
    hookFailed:
        "React Native'e bağlanılamadı, bu yüzden yalnızca mesaj kuralları çalışır.",
    hookUnused: 'React Native henüz Duskcord üzerinden parça yapmadı.',
    hookOff: 'Kurtarma modunda kapalı',
    noInternals:
        "React Native'in özellik hazırlayıcısı bulunamadı, bu yüzden parça kuralları uygulanamıyor.",
    parts: (made, styled) => `Yapılan parça: ${made}, stilli: ${styled}`,
    lastApply: (changed, ms) =>
        `Son uygulama: ${ms} ms içinde ${changed} parça değişti`,
    chatReady: 'Sohbete bağlı',
    chatWaiting: 'Sohbet bekleniyor',
    chatStyled: count => `Stilli mesaj: ${count}`,
    errors: count => `Hata: ${count}`,
    slowParts: count => `Eşleştirme ${count} parçada erken durdu`,
    slowPartsHint:
        'Bazı kurallar onları kaçırmış olabilir. Daha az parçalı ya da parçaları arasında > olan seçiciler daha az iş çıkarır.',
    stopped:
        'Çok fazla hata olduğu için durdu. Kuralları düzelt ve uygulamayı yeniden başlat.',
    off: 'Stiller kapalı.',
    phoenixReady: "Phoenix'in ekranlarına bağlı",
    phoenixRules: (rules, leftOut) =>
        leftOut
            ? `Phoenix'in ekranlarındaki kural: ${rules}, dışarıda kalan: ${leftOut}`
            : `Phoenix'in ekranlarındaki kural: ${rules}`,
    phoenixParts: count => `Şu an stilli öğe: ${count}`,
    phoenixWaiting:
        'Bazı mesajlar stilini bekliyor, çünkü Duskcord onları kimin yazdığını henüz bilmiyor.',
    phoenixStopped:
        "Stiller bir sonraki açılışa kadar Phoenix'in ekranlarını değiştiremez. Nedeni Phoenix günlük dosyasında yazar.",
    phoenixOff:
        'Bu kurallar yeniyken Phoenix çökerek kapandı, bu yüzden kapalı kalıyorlar. Yeniden denemek için bir kuralı değiştir.',
    phoenixLeftOut:
        'Bir bileşenin ya da bir özelliğin adını kullanan kural dışarıda kalır. Phoenix\'te bir kural öğeyi türüne göre, örneğin View, Text ya da Image, ve adına göre seçer, örneğin [accessibilityId="composer.gift"].',
    phoenixMessages:
        "Phoenix'te mesajdaki bağlantı renginin ve dosya saydamlığının yeri yok, bu yüzden mesaj kuralları bunları atlar.",
    phoenixFailed: 'Uygulama kuralları almadı.',
    howToPhoenix:
        'Phoenix\'te bir kural öğeyi türüne göre, örneğin View, Text ya da Image, ve adına göre seçer: [accessibilityId="composer.gift"] { display: none }. Adları "Öğe seç" listeler.',
    howToPhoenixMessages:
        'message kuralları sohbetteki mesajları değiştirir: background, border-left-color, color, name-color ve timestamp-color. Ardına :self, :mentioned, :bot, [author="ID"], [channel="ID"] ya da [guild="ID"] ekle.',

    partsTitle: "Phoenix'in ekranlarındaki öğeler",
    partsHint:
        'Listede, Discord açıldığından beri açtığın ekranların öğeleri var. Aradığın öğe yoksa önce onun ekranını aç.',
    partKind: kind => `Tür: ${kind}`,
    moreParts: count => `Ve ${count} öğe daha. Bulmak için ara.`,
    noParts: 'Öğe bulunamadı.',
    partComment:
        'Kırmızı, bu öğenin yerini gösterir. Yerine kendi özelliklerini yaz.',
    partAdded: 'Kural eklendi. Öğe artık kırmızı.',

    unkept: 'Stiller kaydedilmedi',
    unkeptReminder:
        "Stillerin bir sonraki açılışta gider. Kalmaları için Stiller sayfasında Kaydet'e dokun.",
    keep: 'Kaydet',
    undo: 'Geri al',
    keepTitle: 'Bu stiller kalsın mı?',
    keepBody: seconds =>
        `Her şey düzgün görünüyorsa Kaydet'e dokun. Dokunmazsan ${seconds} sn sonra önceki stillere dönülür.`,
    kept: 'Stiller kaydedildi',
    keptOff:
        'Kurallar kaydedildi, stiller kapalı kaldı. Görmek için normal açılıştan sonra stilleri aç.',
    reverted: 'Önceki stillere dönüldü',
    saveFailed: 'Stiller kaydedilemedi',

    styleThis: 'Bu parçaya stil ver',
    noName: 'Bu parçanın kural için bir adı yok. Üstündeki bir parçayı seç.',

    tooLong: max =>
        `Kurallar ${max} karakterden uzun, bu yüzden hiçbiri uygulanmıyor.`,
    tooManyRules: max => `Yalnızca ilk ${max} kural uygulanır.`,
    unreadable: 'Duskcord bu kuralları okuyamadı.',
    unexpected: text => `"${text}" burada olmamalı.`,
    openBlock: 'Bir { işaretini kapatan } yok.',
    openString: 'Tırnak içindeki bir metnin kapanan tırnağı yok.',
    openComment: 'Bir yorumu kapatan */ yok.',
    atRule: name => `@${name} kuralları desteklenmiyor.`,
    noBlock: 'Bir seçicinin ardından { } gelmiyor.',
    emptySelector: 'Bir seçici boş.',
    badSelector: text =>
        text
            ? `"${text}" burada seçicide olamaz.`
            : 'Bir seçici erken bitiyor.',
    tooComplex: max => `Bir seçici en fazla ${max} parçalı olabilir.`,
    badAttribute: text =>
        text
            ? `[ ] kısmı "${text}" noktasında hatalı.`
            : '[ ] kısmı erken bitiyor.',
    badDeclaration: text =>
        text ? `"${text}" bir özellik değil.` : 'Bir özellik eksik.',
    noColon: name => `${name} için değerden önce iki nokta gerekli.`,
    emptyValue: property => `${property} özelliğinin değeri yok.`,
    badValue: (property, value) => `${property} değeri ${value} olamaz.`,
    takes: (text, expected) => `${text} Alabileceği: ${expected}.`,
    unknownProperty: property => `${property} diye bir özellik yok.`,
    didYouMean: (text, suggestion) => `${text} ${suggestion} mi demek istedin?`,
    unknownPseudo: name => `:${name} desteklenmiyor.`,
    messageSelector: selector =>
        `${selector}: mesaj kuralları yalnızca message, :self, :mentioned, :bot, :not() ve [author], [channel], [guild] alır.`,
    messageProperty: property =>
        `Mesaj kuralları ${property} özelliğini değiştiremez.`,
    viewProperty: property =>
        `${property} yalnızca mesaj kurallarında çalışır.`,
    themeOnly: what => `${what} yalnızca bir temanın stillerinde çalışır.`,
    unknownVariable: name => `Temanın ${name} diye bir ayarı yok.`,
    badCondition: text =>
        `@if "${text}" diye soramaz. @if --anahtar, @if not --anahtar ya da @if --ayar = değer yaz.`,
    tooDeep: max =>
        `En fazla ${max} @if bloğu ya da var() yedeği iç içe olabilir.`,

    takesColor: 'bir renk, örneğin #5865f2, red ya da theme(TEXT_DEFAULT)',
    takesLength: 'piksel olarak bir sayı, örneğin 8',
    takesBox: 'piksel olarak bir ile dört arası sayı, örneğin 8 ya da 4 8',
    orPercent: ', ya da 50% gibi bir yüzde',
    orAuto: ', ya da auto',
    noNegative: ", 0'dan küçük olmadan",
    takesNumber: 'bir sayı',
    wholeNumber: ' (küsuratsız)',
    between: (min, max) => ` (${min} ile ${max} arası)`,
    atLeast: min => ` (en az ${min})`,
    atMost: max => ` (en fazla ${max})`,
    takesOpacity: '0 ile 1 arası bir sayı, ya da bir yüzde',
    takesKeywords: words => `şunlardan biri: ${words}`,
    takesCorners:
        'köşeler için piksel olarak bir ile dört arası sayı, örneğin 8 ya da 8 0',
    takesBorder:
        'bir kalınlık, bir çizgi türü ve bir renk, örneğin 1 solid red',
    takesTransform:
        'scale(1.1), rotate(5deg) ya da translate(4, 0) gibi değişiklikler',
    takesFontFamily: 'bir yazı tipinin adı, örneğin monospace',
    takesFontWeight: 'normal, bold, ya da 100 ile 900 arası',
    takesRatio: 'bir oran, örneğin 16/9 ya da 1.5',
}

export default tr
