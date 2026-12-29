import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    checkForUpdates: 'Güncellemelere kendiliğinden bak',
    checkForUpdatesDescription:
        "Günde bir kez, uygulama açılırken. GitHub'dan küçük bir dosya ister.",

    pluginCards: 'Sohbette eklenti kartları',
    pluginCardsDescription:
        'Depolarından birindeki bir eklentinin bağlantısı, düğmeli bir kart olarak görünür.',

    themeCards: 'Sohbette tema kartları',
    themeCardsDescription:
        'Kod bloğundaki bir tema ya da depolarından birindeki bir temanın bağlantısı, önizlemeli bir kart olarak görünür.',

    leaveVoiceOnClose: 'Uygulama kapanınca sesten çık',
    leaveVoiceOnCloseDescription:
        "Discord'u son uygulamalardan kaydırıp attığında ses kanalından çıkar.",

    turnOffBrokenPlugins: 'Sayfayı bozan eklentileri kapat',
    turnOffBrokenPluginsDescription:
        'Bir eklenti bir sayfayı bozduğunda Duskcord onu kapatır ve sayfayı yeniden gösterir.',

    saveLogs: 'Günlükleri dosyaya kaydet',
    saveLogsDescription:
        'Konsolu telefondaki bir dosyaya yazar, çökmeden hemen önceki satırlar da dahil. Token ve şifreler yazılmaz.',
}

export default tr
