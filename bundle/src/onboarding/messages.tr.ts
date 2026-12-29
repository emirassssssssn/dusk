import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    settings: 'Ayarlar',
    pluginsPage: 'Eklentiler',
    networkPage: 'Ağ',

    title: "Duskcord'u kur",
    openAgain: path => `Kurulum rehberini şuradan yeniden açabilirsin: ${path}`,
    skip: 'Geç',
    getStarted: 'Başla',
    skipSetup: 'Kurulumu geç',
    back: 'Geri',
    done: 'Bitti',
    continue: 'Devam',
    step: (index, total) => `Adım ${index} / ${total}`,

    themes: 'Temalar',
    themesDescription: 'Bütün uygulama için yeni renkler',
    plugins: 'Eklentiler',
    pluginsDescription: 'Açıp kapatabildiğin ek özellikler',
    networkHelp: 'Ağ yardımı',
    networkHelpDescription: "Discord'u engelleyen ağlar için",
    welcome: "Duskcord'a hoş geldin",
    welcomeDescription: path =>
        `Bir dakikadan kısa sürede birkaç şeyi ayarla. Hepsini daha sonra şuradan değiştirebilirsin: ${path}.`,
    whatYouCanSetUp: 'Ayarlayabileceklerin',

    pickTheme: 'Bir tema seç',
    pickThemeDescription:
        'Temalar yalnızca renkleri değiştirir. Denemek için birine dokun.',
    themeNote:
        'Sohbet gibi bazı yerler yeni renkleri yeniden başlatmadan sonra gösterir. Sonunda yeniden başlatabilirsin.',

    turnOnExtras: 'Ek özellikleri aç',
    turnOnExtrasDescription:
        'Duskcord ile gelen küçük eklentiler. Sen açana kadar kapalı kalırlar.',
    findPlugins: path =>
        `Topluluğun eklentilerini şurada bulabilirsin: ${path}.`,

    connectWhereBlocked: "Discord'un engellendiği yerde bağlan",
    connectWhereBlockedDescription:
        "Okul veya iş yeri gibi bazı ağlar Discord'u engeller. Duskcord, her bağlantının başlangıcını daha küçük parçalar hâlinde ya da yalnızca filtrenin gördüğü bir yemle göndererek geçmeyi deneyebilir.",
    goodToKnow: 'Bilmen gerekenler',
    onlyInsideDiscord: "Yalnızca Discord'un içinde",
    onlyInsideDiscordDescription:
        "Yalnızca Discord'un kendi bağlantılarını, bu uygulamanın içinde değiştirir. VPN değildir ve diğer uygulamalar etkilenmez.",
    staysEncrypted: 'Şifreli kalır',
    staysEncryptedDescription:
        'Her şey şifreli kalır ve Duskcord trafiğini okumaz.',
    serverNames: 'Sunucu adları',
    serverNamesDescription:
        'Ağ doğru adresleri vermediği sürece Cloudflare, Google veya AdGuard üzerinden aranır.',
    connectOnBlocked: "Discord'u engelleyen ağlarda bağlan",
    connectOnBlockedDescription:
        'Yalnızca doğrudan yolun engellendiği yerde devreye girer.',
    networkNote: path =>
        `Bunu yalnızca izin verilen yerlerde aç. İstediğin zaman şuradan değiştirebilirsin: ${path}.`,

    allSet: 'Her şey hazır',
    allSetDescription: path =>
        `Bunların hepsini daha sonra şuradan değiştirebilirsin: ${path}.`,
    yourSetup: 'Kurulumun',
    theme: 'Tema',
    turnedOn: count => `${count} tanesi açık`,
    none: 'Yok',
    on: 'Açık',
    off: 'Kapalı',
    restartNow: 'Şimdi yeniden başlat',
    restartNowDescription: 'Yeni renkleri sohbette de gösterir',
    server: 'Duskcord sunucusu',
    serverDescription: 'Yardım, güncelleme haberleri ve yeni eklentiler.',
    joinServer: 'Sunucuya katıl',
}

export default tr
