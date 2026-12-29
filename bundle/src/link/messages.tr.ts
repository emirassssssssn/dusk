import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    link: 'Bilgisayar bağlantısı',
    linkDescription: 'Konsolu bilgisayarda gör ve oradan kod çalıştır',
    linkCommand: 'Bilgisayar bağlantısını açar',

    intro: "Sen eklenti yazarken ağındaki bir bilgisayarın konsolu görmesini ve Discord'da kod çalıştırmasını sağlar.",
    stepRun:
        'Bilgisayarda, Duskcord kaynağının bundle klasöründe deno run link komutunu çalıştır.',
    stepType: 'Gösterdiği adresi ve kodu yaz.',
    stepUse:
        'Bilgisayarda kod yaz. Kod burada çalışır, konsolun satırları orada görünür.',
    warning:
        "Bağlıyken bilgisayar Discord'da her kodu çalıştırabilir: mesajlarını okuyabilir ve senin adına işlem yapabilir. Yalnızca kendi bilgisayarına bağlan.",

    address: 'Bilgisayarın adresi',
    code: 'Kod',
    connect: 'Bağlan',
    disconnect: 'Bağlantıyı kes',
    cancel: 'Vazgeç',
    relink: 'Yeniden bağlan',

    confirmTitle: "Bu bilgisayar Discord'u yönetsin mi?",
    confirmBody: address =>
        `${address} adresindeki bilgisayar, bağlıyken Discord'da her kodu çalıştırabilir. Mesajlarını okuyabilir ve senin adına işlem yapabilir. Bunu senden biri istediyse yapma: hesabını ele geçirmek istiyor.`,

    status: 'Durum',
    idle: 'Bağlı değil',
    connecting: address => `${address} adresine bağlanılıyor...`,
    checking: 'Kod doğrulanıyor...',
    linked: (computer, address) => `${computer} ile bağlı (${address})`,
    since: time => `${time} saatinden beri`,
    runs: count => `Çalıştırılan kod: ${count}`,
    ended: 'Bağlantı kapandı.',
    endedByYou: 'Bağlantıyı sen kestin.',

    invalidAddress:
        'Adresi rakamlarla yaz, örneğin 192.168.1.20 veya 192.168.1.20:4041.',
    notLocal:
        'Yalnızca kendi ağının adresleri: 192.168.x.x, 10.x.x.x veya 172.16.x.x ile 172.31.x.x arası.',
    invalidCode: 'Kod 12 harf ve rakamdan oluşur, örneğin K7QM-2XR9-HT4P.',

    unreachable:
        'O adreste yanıt veren yok. deno run link çalışıyor mu, telefon aynı ağda mı?',
    wrongCode: 'Kod yanlış. Bilgisayarın şu an gösterdiği kodu yaz.',
    busy: 'Bilgisayar başka bir telefona bağlı.',
    version:
        'Bilgisayardaki bağlantı başka bir sürüm. Bilgisayardaki Duskcord kaynağını ya da uygulamayı güncelle.',
    refused: 'Bilgisayar, doğrulama sırasında bağlantıyı kapattı.',
    protocol:
        'Bilgisayar, bağlantının tanımadığı bir şey gönderdi, bu yüzden bağlantı kapandı.',
    closedByComputer: 'Bilgisayar bağlantıyı kapattı.',
    lost: 'Bağlantı koptu.',
    restarted: 'Uygulama yeniden başlayınca bağlantı kapandı.',
    withDetail: (text, detail) => `${text} (${detail})`,
    noBar: 'Uygulama, bağlantıyı gösteren çubuğu çizemedi, bu yüzden bağlanmıyor.',
    noLoader:
        "Uygulamanın bu sürümü bilgisayara bağlanamıyor. En yeni Duskcord'u launcher ile kur.",
    noLink: 'Yeniden bağlanmak için kayıtlı adres ve kod yok. Onları yaz.',

    relinkTitle: 'Bilgisayar bağlantısı kapandı',
    relinkBody: address =>
        `Uygulama yeniden başladı, bu da bağlantıyı kapattı. ${address} ile yeniden bağlanılsın mı?`,

    linking: 'Bağlanıyor...',
    linkedBar: computer => `${computer} ile bağlı`,
    devTools: 'React DevTools',
    pluginCount: count => `${count} eklenti`,

    fromComputer: 'Bilgisayardan',
    devToolsRunning:
        'React DevTools ekranların parçalarını bilgisayarda gösteriyor. Açıkken şifre yazmaman iyi olur.',
    pluginFromComputer: id => `Bilgisayardan gelen eklenti, ${id}`,
}

export default tr
