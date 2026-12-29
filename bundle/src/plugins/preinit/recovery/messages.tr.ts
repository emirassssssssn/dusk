import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    enterRecoveryMode: 'Kurtarma Moduna Gir',
    inRecoveryMode: 'Şu an Kurtarma Modundasın. Çıkmak için yeniden yükle.',
    enterRecoveryModeDescription:
        "Duskcord'u bir açılışlığına yalnızca varsayılan eklentilerle çalıştırır. Eklentiler sorun çıkarıyorsa kullan.",
    recoveryMode: 'Kurtarma Modu',
    recoveryModeDescription:
        'Şu an varsayılan eklentilerle çalışıyorsun. Kurtarma Modunda ek eklentiler başlatılamaz.\n\nSoruna yol açıyor olabilecek eklentileri devre dışı bırak veya kaldır, ardından Kurtarma Modundan çıkmak için uygulamayı yeniden yükle.',
    viewPlugins: 'Eklentileri göster',
    gotIt: 'Anladım',
    loaderOutdated: 'Yükleyici Eski',
    loaderOutdatedDescription: (name, version) =>
        `Yükleyicin eski. Düzeltmeleri almak ve tüm eklentilerle uyumlu kalmak için en son sürüme güncelle.\n\nŞu an ${name} v${version} kullanıyorsun`,

    unableToStart:
        'Uygulama başlatılamadı. Buna büyük olasılıkla bir eklenti neden oluyor.\n\nKurtarma Modunu Kurtarma menüsünden başlatabilirsin.',
    erroringModules: ids => `Hata veren modül zinciri: ${ids}`,
    stacks: 'Yığınlar:',
    noErroringModules: 'Hata veren modül bulunamadı.',

    pageBroke: 'Bu sayfa bozuldu',
    pageBrokeDescription:
        'Uygulamanın geri kalanı çalışıyor. Ne yapacağını seç.',
    whatHappened: 'Ne oldu',
    likelyCause: 'Olası neden',
    tryAgain: 'Yeniden dene',
    reload: 'Yeniden yükle',
    details: 'Ayrıntılar',
    hideDetails: 'Ayrıntıları gizle',
    copyReport: 'Raporu kopyala',
    reportCopied: 'Rapor kopyalandı',
    stack: 'Yığın',
    components: 'Bileşenler',
    copy: 'Kopyala',

    whyInvalidElement:
        "Sayfa, yerinde olmayan bir bileşeni çizmeye çalıştı. Çoğu zaman Discord'un yeni bir sürümde adını değiştirdiği veya kaldırdığı bir parçadır.",
    whyObjectAsChild:
        'Sayfaya, metin veya bileşen gereken yerde bir nesne verildi.',
    whyRenderLoop: 'Sayfanın bir parçası kendini sonu gelmeden yeniden çizdi.',
    whyHooks:
        "Bir bileşen, React kancalarını React'in kabul etmediği şekilde kullandı.",
    whyTextOutsideText: 'Bir metin, metin bileşeninin dışında çizildi.',
    whyMissingNativeView:
        'Sayfa, bu Discord sürümünde olmayan bir yerel görünüme ihtiyaç duyuyor.',
    whyReactCode: code =>
        `React'in ${code} numaralı hatası. Açıklaması react.dev/errors/${code} adresinde.`,
    whyReadProperty: name =>
        `Kod, yerinde olmayan bir şeyden "${name}" değerini okumaya çalıştı.`,
    whyNotAFunction:
        "Kod, işlev olmayan bir şeyi çağırdı. Çoğu zaman Discord'un yeni bir sürümde adını değiştirdiği veya kaldırdığı bir parçadır.",
    whyNotDefined: name => `Kod, var olmayan "${name}" adını kullandı.`,
    whyStackOverflow: 'Kod kendini sonu gelmeden yeniden çağırdı.',
    whyNotAnObject: 'Kod, yerinde olmayan bir şeyi nesne olarak kullandı.',
    whyReadOnly: 'Kod, değiştirilemeyen bir şeyi değiştirmeye çalıştı.',
    whyNotIterable: 'Kod, liste olmayan bir şeyin içinde dolaşmaya çalıştı.',
    whyBadJson: 'Kod, geçerli JSON olmayan bir veriyi okudu.',

    causeThrew: 'Hata bu eklentinin kodundan çıktı.',
    causeCalled:
        'Hata veren işlemi bu eklentinin kodu çalıştırdı. Neden bu olmayabilir.',
    causeRendered: 'Bu eklentinin kendi parçası bozuldu.',
    causeAround:
        'Bu eklentinin çizdiği bir parça, bozulan parçanın çevresinde. Neden bu olmayabilir.',
    causeDuskcord:
        "Hata Duskcord'un kendi kodundan çıktı. Arkasında yine de bir eklenti olabilir.",
    causeDiscord:
        "Hata Discord'un kodundan çıktı. Arkasında bu sayfayı değiştiren bir eklenti olabilir.",
    causeUnknown: 'Hata nereden çıktığını söylemiyor.',
    pluginVersion: (name, version) => `${name} ${version}`,
    pluginIsOff: 'Bu eklenti şu an kapalı.',
    pluginNotInstalled: 'Bu eklenti artık kurulu değil.',
    pluginOfDuskcord: 'Bu eklenti Duskcord ile gelir ve açık kalır.',

    checking: 'Bu sayfayı neyin bozduğuna bakılıyor...',
    turningOff: name => `Bu sayfayı bozan ${name} kapatılıyor...`,
    turningOnAgain: name =>
        `${name} yeniden açılıyor, çünkü kapatmak işe yaramadı...`,
    undone: name =>
        `Duskcord ${name} eklentisini kapattı ama sayfa yine onun kodunda bozuldu. Bu yüzden ${name} yeniden açıldı.`,
    undoneWaiting: name =>
        `Duskcord ${name} eklentisini kapattı ama sayfa yine onun kodunda bozuldu. Bu yüzden ${name} yeniden açıldı ve uygulamanın bir sonraki açılışında çalışacak.`,
    undoneTitle: name => `${name} yeniden açıldı`,
    undoneBody: 'Kapatmak, bozulan sayfayı düzeltmedi.',
    startsWithApp: names =>
        `Yeniden açıldı, uygulamanın bir sonraki açılışında çalışacak: ${names}`,
    turnOffAndRetry: name => `${name} eklentisini kapat ve yeniden dene`,
    turnedOffStillBroken: name =>
        `${name} kapatıldı ama sayfa yine bozuldu. Neden bu olmayabilir.`,
    turnOnAgain: name => `${name} eklentisini yeniden aç`,
    turnOnAgainShort: 'Yeniden aç',
    turnOffFailed: reason => `Eklenti kapatılamadı. ${reason}`,
    turnOnFailed: reason => `Eklenti açılamadı. ${reason}`,
    failedToStart: names => `Başlatılamadı, bu yüzden kapalı kalıyor: ${names}`,
    turnedOffTitle: name => `${name} kapatıldı`,
    turnedOffBody: 'Bulunduğun sayfayı bozdu.',
    turnedOffBodyWithOthers: count =>
        `Bulunduğun sayfayı bozdu. Ona ihtiyaç duyan ${count} eklenti de kapandı.`,
    othersOffToo: count => `Ona ihtiyaç duyan ${count} eklenti de kapandı.`,
}

export default tr
