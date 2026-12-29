import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    console: 'Konsol',
    consoleDescription: 'Uygulamanın ve eklentilerinin kayıtları',
    logFiles: 'Günlük dosyaları',
    logFilesDescription:
        "Kaydedilen günlükler, okumak ya da İndirilenler'e kaydetmek için",

    all: 'Tümü',
    errors: 'Hatalar',
    warnings: 'Uyarılar',
    info: 'Bilgi',
    debug: 'Ayrıntı',
    withCount: (label, count) => `${label} (${count})`,
    privacy:
        'Token, şifre, anahtar ve e-posta adresleri gizlenir. Bir günlüğü paylaşmadan önce oku, içinde yine de adlar ve mesajlar olabilir.',
    nothingLogged: 'Henüz kayıt yok.',
    noMatch: 'Eşleşen satır yok.',
    paused: count => `Duraklatıldı. ${count} yeni satır bekliyor.`,
    pause: 'Duraklat',
    resume: 'Sürdür',
    more: 'Diğer',
    copyShown: 'Gösterilen satırları kopyala',
    copyShownDescription: 'Saatleri ve düzeyleriyle, hata bildirimi için',
    clearConsole: 'Konsolu temizle',
    clearConsoleDescription: 'Günlük dosyası satırlarını korur',
    crash: 'Çökme',
    levelError: 'Hata',
    levelWarning: 'Uyarı',
    levelInfo: 'Bilgi',
    levelDebug: 'Ayrıntı',
    entryTitle: (level, time) => `${level}, saat ${time}`,
    copied: 'Panoya kopyalandı',
    copiedNewest: count =>
        `Pano sınırlı olduğu için en yeni ${count} satır kopyalandı`,
    copy: 'Kopyala',
    close: 'Kapat',
    fileFailed: reason =>
        `Günlük dosyasına yazma durdu (${reason}). Yeniden denemek için Günlükleri dosyaya kaydet ayarını kapatıp aç.`,

    logFilesIntro:
        'Duskcord bunları "Günlükleri dosyaya kaydet" açıkken yazar. Uygulamanın her açılışı yeni bir dosya başlatır. En yeni 10 dosya, toplam 10 MB\'a kadar saklanır.',
    switchIsOff:
        'Anahtar kapalı, bu yüzden yeni bir şey yazılmıyor. Duskcord ayarlarından "Günlükleri dosyaya kaydet" anahtarını aç.',
    loading: 'Yükleniyor...',
    noLogFiles: 'Henüz günlük dosyası yok.',
    files: 'Dosyalar',
    beingWritten: 'Şu an yazılıyor',
    fileDetails: (size, time) => `${size}, son satır ${time}`,
    view: 'Oku',
    saveToDownloads: "İndirilenler'e kaydet",
    saveToDownloadsDescription:
        'Gönderebileceğin ya da bilgisayarda açabileceğin bir metin dosyası olarak',
    copyFile: 'Kopyala',
    deleteFile: 'Sil',
    deleteAll: 'Tüm günlük dosyalarını sil',
    deleteAllTitle: 'Tüm günlük dosyaları silinsin mi?',
    deleteAllDescription:
        'Dosyalar kalıcı olarak silinir. Uygulamadaki konsol satırlarını korur.',
    delete: 'Sil',
    cancel: 'İptal',
    refresh: 'Yenile',
    savedTo: path => `Şuraya kaydedildi: ${path}`,
    saveFailed: reason => `Dosya kaydedilemedi. ${reason}`,
    actionFailed: reason => `Bu işlem olmadı. ${reason}`,
    storagePermission:
        'Kaydetmek için depolama izni gerekiyor. Android ayarlarından izin ver: Uygulamalar, bu uygulama, İzinler.',
    fileGone: 'Dosya artık yok.',
    shownEnd:
        "Bu, büyük bir dosyanın sonu. Tamamı için dosyayı İndirilenler'e kaydet.",
    copiedEnd: 'Pano sınırlı olduğu için dosyanın sonu kopyalandı',
}

export default tr
