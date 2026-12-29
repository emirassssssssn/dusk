import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    exitSelf: 'Kendiliğinden kapandı',
    signaled: 'Sistem tarafından sonlandırıldı',
    lowMemory: 'Android kapattı, bellek az',
    crash: 'Çöktü',
    crashNative: 'Yerel kodda çöktü',
    anr: 'Yanıt vermeyi bıraktı',
    initializationFailure: 'Başlatılamadı',
    permissionChange: 'İzin değişikliğinden sonra kapandı',
    excessiveResourceUsage: 'Android kapattı, fazla pil veya işlemci kullanımı',
    userRequested: 'Sen durdurdun',
    userStopped: 'Görev yöneticisinden durduruldu',
    dependencyDied: 'Bağlı olduğu bir uygulamayla birlikte kapandı',
    other: 'Android kapattı',
    freezer: 'Android dondurulmuşken kapattı',
    packageStateChange: 'Uygulama değiştiği için kapandı',
    packageUpdated: 'Güncelleme için kapandı',
    unknown: 'Kapandı, nedeni bilinmiyor',

    crashedJs: 'Çöktü, JavaScript hatası',
    restartedBy: who => `${who} yeniden başlattı`,
    swipedAway: 'Son uygulamalardan kaydırılıp kapatıldı',
    signal: status => `Sinyal ${status}`,
    whileOpen: 'açıkken',
    inBackground: 'arka plandayken',
    likelyPlugin: id => `Olası neden: ${id} eklentisi`,
    involvedPlugin: id =>
        `Hata veren kodu ${id} eklentisi çalıştırdı. Neden o olmayabilir.`,
}

export default tr
