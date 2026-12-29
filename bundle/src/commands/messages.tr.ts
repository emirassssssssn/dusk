import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    infoCommand: 'Bu telefondaki Duskcord ve Discord sürümlerini gösterir',
    pluginsCommand: 'Çalışan eklentileri listeler',
    reloadCommand: "Discord'u yeniden başlatır",
    settingsCommand: 'Duskcord ayarlarını açar',
    crashLogCommand: "Discord'un neden kapandığını söyleyen çökme kaydını açar",
    consoleCommand:
        'Uygulamanın ve eklentilerinin kayıtlarını gösteren konsolu açar',

    sendOption: 'Herkesin görmesi için bu sohbete gönder',
    pageOption: 'Açılacak sayfa',

    pluginsPage: 'Eklentiler',
    themesPage: 'Temalar',
    networkPage: 'Ağ',
    languagePage: 'Dil',
    crashLogPage: 'Çökme kaydı',
    consolePage: 'Konsol',

    loader: 'Yükleyici',
    system: 'Sistem',
    device: 'Cihaz',
    language: 'Dil',
    plugins: 'Eklentiler',
    pluginCount: (running, added) =>
        `${running} çalışıyor, ${added} tanesini sen ekledin`,

    addedPlugins: count => `Eklediğin eklentiler (${count})`,
    noAddedPlugins: 'Eklediğin eklentilerden çalışan yok.',
    builtInPlugins: count =>
        `${count} eklenti daha Duskcord ile birlikte gelir.`,
    andMore: count => `ve ${count} tane daha`,

    pageDidNotOpen: 'Sayfa açılmadı. Ayarlardan açmayı dene.',
}

export default tr
