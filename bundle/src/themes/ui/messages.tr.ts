import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    keepTheme: name => `${name} kalsın mı?`,
    keepVersion: name => `${name} temasının yeni sürümü kalsın mı?`,
    keepSettings: name => `${name} temasının bu ayarları kalsın mı?`,
    keepThemeBody: seconds =>
        `Her şey doğru görünüyorsa Kaydet'e dokun. Yoksa ${seconds} sn sonra önceki tema geri gelir.`,
    keepVersionBody: seconds =>
        `Her şey doğru görünüyorsa Kaydet'e dokun. Yoksa ${seconds} sn sonra önceki sürüm geri gelir.`,
    keepSettingsBody: seconds =>
        `Her şey doğru görünüyorsa Kaydet'e dokun. Yoksa ${seconds} sn sonra önceki ayarlar geri gelir.`,
    keep: 'Kaydet',
    undo: 'Geri al',
    kept: 'Tema kaydedildi',
    reverted: 'Önceki temaya dönüldü',
    saveFailed: 'Tema kaydedilemedi',

    themesInRecovery:
        'Discord, Kurtarma Modunda kendi renklerini korur. Burada seçtiğin bir Duskcord teması yeniden başlatmadan sonra görünür. Eklediğin temalar normal bir başlangıçtan sonra seçilebilir.',
    discordColors: "Discord'un kendi renkleri",
    discordColorsDescription:
        "Discord'un görünüm ayarlarındaki tema, değişiklik olmadan",
    discord: 'Discord',
    preview: name => `${name} önizlemesi`,
    themeBy: author => `Yapan: ${author}`,
    version: version => `Sürüm ${version}`,
    settings: 'Ayarlar',
    copy: 'Kopyala',
    remove: 'Kaldır',
    removeTitle: name => `${name} kaldırılsın mı?`,
    removeBody: 'Tema ve ayarları silinir. Daha sonra yeniden ekleyebilirsin.',
    cancel: 'Vazgeç',
    copied: 'Tema metin olarak kopyalandı',
    hasStyles: 'Bu tema uygulamanın bazı parçalarını stillerle de değiştirir.',
    stylesOff:
        'Stiller kapalı, bu yüzden bu temanın stilleri görünmüyor. Stiller sayfasından açabilirsin.',
    fromRepository: name => `${name} deposundan`,
    fromClipboard: 'Panodan eklendi',
    fromFile: 'Dosyadan eklendi',
    fromChat: 'Bir mesajdan eklendi',
    builtIn: "Duskcord'un temaları",
    addedByYou: 'Eklediklerin',
    noAdded:
        'Eklediğin temalar burada görünür. Depolarındaki temalara göz at ya da bir temayı metin olarak ekle.',
    updateBadge: version => `Güncelleme: ${version}`,
    store: 'Tema mağazası',
    browse: 'Temalara göz at',
    browseDescription: 'Depolarındaki temalar, önizlemeleriyle',
    updatesCount: count => `${count} güncelleme`,
    updates: 'Güncellemeler',
    updateFrom: (installed, offered) => `${installed} → ${offered}`,
    updateAll: 'Tümünü güncelle',
    updated: name => `${name} güncel`,
    updatedCount: count => `${count} tema güncellendi`,
    updateOut: name => `${name} temasının yeni sürümü çıktı`,
    updatesOut: count => `${count} temanın yeni sürümü çıktı`,
    updatesOutBody: 'Görmek ve güncellemek için Temalar sayfasını aç.',
    open: 'Aç',
    later: 'Sonra',
    add: 'Tema ekle',
    addFromClipboard: 'Panodan ekle',
    addFromClipboardDescription:
        'Önce bir temanın metnini kopyala. Temalar yalnızca veridir: renkler, ayarlar ve stiller. Kod çalıştıramazlar.',
    addFromFile: 'Dosyadan ekle',
    addFromFileDescription: 'Bu telefonda JSON dosyası olarak kayıtlı bir tema',
    noTheme: 'Metinde bir tema yok.',
    added: name => `${name} eklendi`,
    reloadApp: 'Uygulamayı yeniden yükle',
    reloadAppDescription:
        'Bazı yerler renklerini yalnızca Discord başlarken değiştirir',
    otherActions: 'Diğer',

    search: 'Temalarda ara',
    sortBy: 'Sıralama',
    sortName: 'Ad',
    sortNewest: 'En yeni',
    tags: 'Etiketler',
    allTags: 'Tümü',
    install: 'Yükle',
    use: 'Kullan',
    update: 'Güncelle',
    inUse: 'Kullanılıyor',
    replace: 'Değiştir',
    otherWithSameId:
        'Bu kimlikle başka bir temayı ya da onun başka bir yerden gelen bir sürümünü zaten ekledin. Bu tema onun yerini alır.',
    loading: 'Depolarındaki temalar okunuyor...',
    noThemes:
        "Depolarında henüz tema yok. Depolar Eklentiler bölümündedir ve Duskcord'un kendi deposu baştan beri oradadır.",
    noMatches: 'Eşleşen tema yok.',
    unsupported:
        'Bu Duskcord henüz depolardaki temaları listeleyemiyor. Duskcord’u başlatıcıdan güncelle.',
    problems: count => `Depolarındaki ${count} tema okunamıyor`,
    refreshFailed: count => `${count} depoya ulaşılamadı`,
    updatedOn: date => `Güncellendi: ${date}`,
    details: 'Ayrıntılar',
    installed: name => `${name} eklendi`,
    settingsCount: count => `${count} ayar`,

    themeSettings: 'Tema ayarları',
    notOn: name => `Ayarlarını değiştirmek için ${name} temasını aç.`,
    turnOn: 'Aç',
    settingsInRecovery:
        'Kurtarma Modu tema göstermez, bu yüzden ayarları ancak normal bir başlangıçtan sonra değişebilir.',
    noSettings: 'Bu temanın ayarı yok.',
    gone: 'Bu tema artık yok.',
    settingsIntro:
        'Bir değişiklik hemen görünür ve alttaki kart onu kaydeder. Cevap vermezsen önceki ayarlar geri gelir.',

    cardHeader: 'DUSKCORD TEMASI',
    cardSubtitle: (version, author) =>
        author ? `Sürüm ${version}, ${author}` : `Sürüm ${version}`,
    cardView: 'Göster',
    cardFailed: reason => `Tema açılamadı. ${reason}`,
    noLongerOffered: 'Açık depolarından hiçbiri artık bu temayı sunmuyor.',
}

export default tr
