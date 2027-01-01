import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    loader: 'Yükleyici',
    reloadApp: 'Uygulamayı Yeniden Yükle',
    crashLog: 'Çökme kaydı',
    whyDiscordClosed: 'Discord neden kapandı',
    developerMode: 'Geliştirici Modu',
    unavailableInRecovery:
        'Kurtarma Modunda kullanılamaz. Çıkmak için yeniden yükle.',
    developerModeDescription:
        "Duskcord'un iç API'lerini geliştirme amacıyla açar. İstemci modunun fark edilmesini kolaylaştırır. Dikkatli kullan.",
    developerModeFailed: reason =>
        `Geliştirici Modu değiştirilemedi: ${reason}`,
    discordServer: 'Discord Sunucusu',
    license: 'Lisans',
    licenseFailed: 'Lisans yüklenemedi.',
    fetching: 'Getiriliyor...',
    network: 'Ağ',
    setupGuide: 'Kurulum Rehberi',
    setupGuideDescription: 'Temayı, eklentileri ve ağ yardımını yeniden seç.',
    setupGuideMissing: "Discord'un bu sürümünde bunun bir parçası eksik.",
    setupGuideFailed: reason => `Kurulum rehberi açılamadı. ${reason}`,
    sourceCode: 'Kaynak Kodu',
    themes: 'Temalar',
    language: 'Dil',
    sameAsDiscord: 'Discord ile aynı',
    languageDescription:
        "Duskcord'un kendi metinlerinin dili. Başkalarının eklentileri kendi dilinde kalır.",
    languageFailed: reason => `Dil kaydedilemedi. ${reason}`,

    features: 'Özellikler',
    versions: 'Sürümler',
    troubleshooting: 'Sorun Giderme',
    actions: 'İşlemler',
    developer: 'Geliştirici',
    tagline:
        'Telefonundaki Discord için eklentiler ve daha fazlası. emirassn tarafından, Valenced temel alınarak yapıldı.',

    copied: 'Panoya kopyalandı',
    phoenixLayer: "Duskcord'un Phoenix katmanı",
    phoenixEngine: "QuickJS, Duskcord'un kendi motoru",
    close: 'Kapat',
    cancel: 'İptal',
    copy: 'Kopyala',

    statusInitializing: 'Başlatılıyor',
    statusActive: 'Etkin',
    statusDisabled: 'Kapalı',
    statusPermissionRequired: 'İzin Gerekli',
    statusConnectionFailed: 'Bağlantı Başarısız',
    statusUnsupportedNetwork: 'Desteklenmeyen Ağ',
    proxyOn: 'Açık',
    proxyOff: 'Kapalı',
    proxyReplaced: 'Başka biri kullanımda',
    proxyFailed: 'Başlatılamadı',
    loadingDiagnostics: 'Tanılama yükleniyor...',
    engine: 'Motor',
    connectOnBlocked: "Discord'u engelleyen ağlarda bağlan",
    connectOnBlockedDescription:
        'Discord bağlantılarının başlangıcının gönderilme biçimini, yalnızca doğrudan yolun engellendiği yerde değiştirir. Diğer uygulamalar etkilenmez.',
    allowSecureDns: "Güvenli DNS'e izin ver",
    allowSecureDnsDescription:
        "Ağ yanlış adresler verdiğinde Discord'un sunucularını Cloudflare, Google veya AdGuard üzerinden arar.",
    connection: 'Bağlantı',
    dnsResolution: 'DNS çözümleme',
    mediaCdn: 'Medya (CDN)',
    lastCheck: 'Son denetim',
    lastSuccess: 'Son başarılı bağlantı',
    details: 'Ayrıntılar',
    none: 'Yok',
    method: 'Yöntem',
    alsoWorksHere: methods => `Burada şunlar da çalışıyor: ${methods}`,
    system: 'Sistem',
    firstConnection: 'İlk bağlantı',
    firstConnectionDescription: 'Başlangıçtan bir sunucu yanıt verene kadar',
    firstCheck: 'İlk denetim',
    firstCheckDescription:
        'Discord bunu yalnızca henüz hiçbir şey bilinmiyorsa bekler',
    appProxy: 'Uygulama vekili',
    appProxyDescription:
        "Discord'un bağlantılarını uygulamanın içinde motora getirir",
    connections: 'Bağlantılar',
    connectionsDescription: (proxied, retried) =>
        `Discord başladığından beri. ${proxied} tanesi vekilden geçti, ${retried} tanesi başka bir yöntem gerektirdi.`,
    connectionsValue: (seen, adjusted, failed) =>
        `${seen} görüldü, ${adjusted} ayarlandı, ${failed} başarısız`,
    methodsOnNetwork: 'Bu ağdaki yöntemler',
    methodAnswers: (answered, unanswered) =>
        `${answered} bağlantı yanıt aldı, ${unanswered} almadı`,
    checkAgain: 'Yeniden denetle',
    copyDiagnostics: 'Tanılamayı kopyala',
    copyDiagnosticsDescription: 'Sunucu adı, adres veya hesap verisi içermez.',
    log: 'Kayıt',
    engineNotRunning: 'Ağ motoru çalışmıyor.',
    checkResult: (ok, durationMs) =>
        `${ok ? 'Tamam' : 'Başarısız'}, ${durationMs} ms`,
    notChecked: 'Denetlenmedi',
    noneYet: 'Henüz yok',
    methodWorks: 'Çalışıyor',
    methodFails: 'Başarısız',
    methodNotKnown: 'Bilinmiyor',
    methodInUse: state => `${state}, kullanımda`,

    loadingCrashLog: 'Çökme kaydı yükleniyor...',
    crashLogIntro:
        "Çökmeler ve Android'in uygulamayı her kapatışı, en yenisi en üstte. Uygulama kendiliğinden kapanırsa hemen ardından burayı aç ve raporu kopyala. Sen kopyalayana kadar her şey bu telefonda kalır.",
    crashLogOldAndroid:
        "Android 10 ve öncesi bir uygulamanın neden kapandığını bildirmez. Yalnızca Duskcord'un gördüğü çökmeler listelenir.",
    history: 'Geçmiş',
    historyWithProblems: problems => `Geçmiş, bakılacak ${problems} kayıt`,
    nothingYet: 'Henüz bir şey yok',
    nothingYetDescription: 'Kapanmalar gerçekleştikten sonra burada görünür.',
    refresh: 'Yenile',
    copyReport: 'Raporu kopyala',
    copyReportDescription: 'Token, e-posta veya bağlantı sorgusu içermez.',
    clear: 'Temizle',
    clearCrashLogTitle: 'Çökme kaydı temizlensin mi?',
    clearCrashLogDescription:
        "Duskcord'un kaydettiği çökmeleri siler ve eski kapanmaları gizler.",
}

export default tr

/**
 * What the loader says about the network, by its English text.
 * `tests/native-texts.test.ts` reads the loader's code, and fails for a text that is missing here.
 */
export const nativeTr: Record<string, string> = {
    Starting: 'Başlatılıyor',
    Stopped: 'Durduruldu',
    'The check failed unexpectedly':
        'Denetim beklenmedik biçimde başarısız oldu',
    'Turned off in the settings': 'Ayarlardan kapatıldı',
    "There's no network connection": 'Ağ bağlantısı yok',
    'This network wants you to sign in first':
        'Bu ağ önce oturum açmanı istiyor',
    'Checking the connection to Discord': "Discord'a bağlantı denetleniyor",
    'Helping you connect on a network that blocks Discord':
        "Discord'u engelleyen bir ağda bağlanmana yardım ediyor",
    'Not needed, as Discord can be reached directly':
        "Gerekli değil, çünkü Discord'a doğrudan ulaşılabiliyor",
    'This network has no internet access': 'Bu ağın internet erişimi yok',
    "This network blocks Discord in a way that the engine can't get around":
        "Bu ağ Discord'u motorun aşamadığı bir biçimde engelliyor",
    "The address couldn't be looked up": 'Adres bulunamadı',
    "The server couldn't be reached": 'Sunucuya ulaşılamadı',
    'The connection was closed while it was being secured':
        'Bağlantı güvenli hâle getirilirken kapatıldı',
    "The server didn't answer while the connection was being secured":
        'Bağlantı güvenli hâle getirilirken sunucu yanıt vermedi',
    "Something else answered in the server's place, with an invalid certificate":
        'Sunucunun yerine başka bir şey, geçersiz bir sertifikayla yanıt verdi',
    'The server sent an unexpected answer':
        'Sunucu beklenmeyen bir yanıt gönderdi',
    "This device's TLS stack doesn't let the engine adjust connections":
        'Bu cihazın TLS yığını motorun bağlantıları ayarlamasına izin vermiyor',
    Cancelled: 'İptal edildi',
}
