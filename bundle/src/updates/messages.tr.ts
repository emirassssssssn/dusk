import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    updates: 'Güncellemeler',
    updatesDescription: "Neler değişti ve Duskcord'un yeni sürümleri",
    updatesCommand: "Duskcord'un Güncellemeler sayfasını açar",

    groupNew: 'Yeni',
    groupImproved: 'İyileştirildi',
    groupFixed: 'Düzeltildi',

    whatsNewIn: version => `Duskcord ${version} ile gelenler`,
    whatsNew: 'Duskcord ile gelenler',
    gotIt: 'Anladım',
    allVersions: 'Tüm sürümler',

    updateOut: version => `Duskcord ${version} çıktı`,
    updateOutBody: 'Onu launcher kurar. Ayarların ve eklentilerin kalır.',
    seeWhatsNew: 'Yenilikleri gör',
    later: 'Sonra',

    installed: version => `Duskcord ${version} kurulu`,
    upToDate: 'En yeni sürümü kullanıyorsun.',
    testBuild: latest =>
        `Bu bir test sürümü, son kararlı sürüm ${latest} sürümünden daha yeni.`,
    testBuildBody:
        'Launcher ayarlarında Test sürümleri açık olduğu sürece launcher yeni test sürümlerini getirir.',
    notCheckedYet: 'Henüz denetlenmedi.',
    checking: 'Güncellemelere bakılıyor...',
    lastChecked: when => `Son denetim: ${when}`,
    releasedOn: day => `Yayın tarihi: ${day}`,
    checkNow: 'Şimdi denetle',
    openLauncher: "Launcher'ı aç",
    howToUpdate:
        'Launcher yeni sürümü indirir, denetler ve bunun üzerine kurar. Hesabın, ayarların ve eklentilerin kalır.',
    noNotes: 'Bu sürüm değişiklik listesi olmadan geldi.',

    checkFailed: reason => `Güncellemelere bakılamadı. ${reason}`,
    failureNetwork: "GitHub'a bağlantı yok.",
    failureTimeout: 'GitHub zamanında yanıt vermedi.',
    failureHttp: status => `GitHub ${status} hatasıyla yanıt verdi.`,
    failureInvalid:
        'Gelen yanıt bu sürümün okuyabildiği bir güncelleme dosyası değil.',
    failureUnavailable: 'Bu derlemede sorulacak bir yer tanımlı değil.',

    launcherMissingTitle: 'Launcher bu telefonda yok',
    launcherMissingBody:
        "Güncellemeleri launcher kurar. Onu Duskcord'un sürümler sayfasından alabilirsin.",
    openReleasesPage: 'Sayfayı aç',
    launcherFailed: reason => `Launcher açılamadı. ${reason}`,
    close: 'Kapat',

    plugins: 'Eklentiler',
    pluginUpdates: 'Eklenti güncellemeleri',
    pluginUpdatesCount: count => `${count} güncelleme bekliyor`,
    pluginsUpToDate: 'Tüm eklentiler güncel',
    pluginsUnknown: 'Bakmak için aç',

    thisVersion: 'Bu sürüm',
    earlierVersions: 'Önceki sürümler',
    changesCount: count => `${count} değişiklik`,
    noChangelog: 'Bu sürümün değişiklik listesi yok.',

    settings: 'Ayarlar',
}

export default tr
