import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    cancel: 'İptal',
    continue: 'Devam',
    gotIt: 'Anladım',
    install: 'Kur',
    uninstall: 'Kaldır',
    uninstallUpdates: 'Güncellemeleri kaldır',
    disable: 'Devre dışı bırak',
    restart: 'Yeniden başlat',
    remove: 'Kaldır',
    refresh: 'Yenile',
    reload: 'Yeniden yükle',
    advanced: 'Gelişmiş',
    updates: 'Güncellemeler',
    repository: 'Depo',
    channels: 'Kanallar',
    versions: 'Sürümler',
    copied: 'Panoya kopyalandı',
    checkingForUpdates: 'Güncellemeler denetleniyor...',
    filterAndSort: 'Filtrele ve Sırala',
    sortBy: 'Sıralama ölçütü',
    reverseResults: 'Sonuçları ters çevir',
    installTitle: name => `${name} kurulsun mu?`,
    downloading: (name, version) => `${name} ${version} indiriliyor`,
    downloadProgress: (received, total, index, count) =>
        `${received} / ${total} (${index} / ${count})`,
    upToVersion: version => `v${version} sürümüne kadar`,
    upToVersionInline: version => `v${version} sürümüne kadar`,

    plugins: 'Eklentiler',
    enabledCount: (count, recovery) =>
        `${count} etkin${recovery ? ' (kurtarma)' : ''}`,
    browsePlugins: 'Eklentilere Göz At',
    pluginUpdates: 'Eklenti Güncellemeleri',

    updateCheckFailed: 'Eklenti güncellemeleri denetlenemedi',
    updatedReloadToApply: (name, version) =>
        `${name} ${version} güncellendi, uygulamak için yeniden yükle`,
    updatedPlugin: name => `${name} güncellendi`,
    installedPlugin: name => `${name} kuruldu`,

    filterEnabled: 'Etkin',
    filterDisabled: 'Devre dışı',
    filterHasErrors: 'Hatası var',
    filterPendingReload: 'Yeniden yükleme bekliyor',
    filterPendingUpdate: 'Güncelleme bekliyor',
    filterConfigurable: 'Yapılandırılabilir',
    filterConfigurableDescription:
        'Açılıp kapatılabilir veya yapılandırılabilen ayarları vardır.',
    filterInternal: 'Yerleşik',
    filterInternalDescription: 'Duskcord ile birlikte gelir.',
    sortName: 'Ad',
    sortEnabledFirst: 'Önce etkin olanlar',
    browsePluginsLabel: 'Eklentilere göz at',
    recoveryMode: 'Kurtarma Modu',
    recoveryModeDescription:
        'Şu an varsayılan eklentilerle çalışıyorsun. Kurtarma Modunda ek eklentiler başlatılamaz.\n\nSoruna yol açıyor olabilecek eklentileri devre dışı bırak veya kaldır, ardından Kurtarma Modundan çıkmak için uygulamayı yeniden yükle.',
    exitRecoveryMode: 'Kurtarma Modundan Çık',
    reloadToApply: 'Değişiklikleri uygulamak için yeniden yükle',
    pendingChanges: (updates, reloads) => {
        const parts: string[] = []
        if (updates) parts.push(`${updates} eklenti güncellemesi`)
        if (reloads) parts.push(`${reloads} eklenti değişikliği`)
        return `${parts.join(' ve ')} yeniden yüklemeden sonra uygulanacak.`
    },
    reloadNow: 'Şimdi yeniden yükle',
    noPluginsFound:
        'Eklenti bulunamadı. Aramanı veya filtrelerini değiştirmeyi dene.',

    noPluginsAvailable:
        'Kullanılabilir eklenti yok.\nBir şekilde listenin sonuna gelmiş olmalısın!',
    sortNameAZ: 'Ad (A-Z)',
    sortSizeSmallest: 'Boyut (önce en küçük)',
    sortNewest: 'Önce en yeni',
    filterByRepositories: 'Depolara göre filtrele',
    source: 'Kaynak',
    allTags: 'Tümü',
    screenshots: 'Ekran görüntüleri',
    screenshotOf: (name, number) => `${name}, ekran görüntüsü ${number}`,

    filterBy: 'Filtre ölçütü',
    matchAll: 'Tümü eşleşsin',
    matchAllDescription:
        'Eklentilerin görünmesi için seçili tüm filtrelerle eşleşmesi gerekir.',

    moveUp: 'Yukarı taşı',
    moveDown: 'Aşağı taşı',
    copyUrl: "URL'yi kopyala",
    refreshSomeFailed: 'Bazı depolar yenilenemedi...',
    checkFailed: 'Güncellemeler denetlenemedi...',
    allUpToDate: 'Tüm eklentiler güncel!',
    lastChecked: date => `Son denetim: ${date}`,
    repositoryUrl: "Depo URL'si",
    addRepository: 'Depo ekle',
    repositories: 'Depolar',
    updatesPausedFor: count =>
        `${count} eklentinin güncellemeleri duraklatıldı.`,
    autoUpdate: 'Eklentileri otomatik güncelle',
    autoUpdateDescription:
        'Açılıştan sonra depoları denetler ve eklenti güncellemelerini uygular.',
    skipMetered: 'Kotalı ağlarda atla',
    skipMeteredDescription:
        'Kotalı bağlantılarda otomatik güncellemeleri atlar.',
    checkForUpdates: 'Güncellemeleri denetle',
    viewUpdates: 'Güncellemeleri gör',
    updatesAvailable: count => `${count} güncelleme var`,
    installFromFile: 'Dosyadan kur',
    restoreDefaultRepository: 'Varsayılan depoyu geri yükle',
    nothingToRestore: 'Geri yüklenecek bir şey yok',

    updatePlugin: name => `${name} eklentisini güncelle`,
    updatedPlugins: count =>
        `${count} eklenti güncellendi. Uygulamak için yeniden yükle.`,
    reloadToUpdate: 'Güncellemek için yeniden yükle',
    pendingUpdatesApply: count =>
        `${count} eklenti güncellemesi yeniden yüklemeden sonra uygulanacak.`,
    noUpdates: 'Güncelleme yok',
    noUpdatesDescription:
        'Geliştiricilerimiz yeni ve heyecan verici güncellemeler yayınladıkça tekrar uğra!',
    goBack: 'Geri dön',
    updatesSelected: (selected, total) =>
        `${total} güncellemeden ${selected} tanesi seçildi`,
    togglesUpdating: 'Bu eklentinin güncellenmesini açar veya kapatır',
    updatePlugins: count => `${count} eklentiyi güncelle`,

    issueBreaks: (dependent, name, range, fixable) =>
        `${name} ${range} gerektiren ${dependent} eklentisini bozar.${fixable ? ' Bunu düzeltmek için onun güncellemesini seç.' : ''}`,
    issueConflict: (dependent, dependentVersion, name, range, version) =>
        `${dependent} v${dependentVersion}, ${name} ${range} gerektiriyor ama v${version} alıyor.`,
    issuePaused: (name, installed, range) =>
        `${name} v${installed} sürümünde duraklatıldı ama ${range} gerekiyor. Önce güncellemelerini sürdür.`,
    issueNoVersion: (name, range) =>
        `${name} için ${range} ile eşleşen bir sürüm yok`,
    issueSkipsOptional: (name, problem) =>
        `İsteğe bağlı ${name} atlanıyor. ${problem}`,
    issueVersionUnavailable: version => `${version} sürümü mevcut değil`,
    issueUnavailable: 'Deposunda mevcut değil',
    issueHeld: version =>
        `Güncellemeler v${version} sürümünde duraklatıldı. Güncellemek için "Güncellemelere izin ver" seçeneğini aç.`,
    issueDowngrade: (from, to) => `v${from} sürümünden v${to} sürümüne düşürür`,
    issueUpToDate: 'Zaten güncel',
    noteChannelFallback: (channelVersion, channel, available) =>
        `${channel} kanalındaki v${channelVersion} kurulumunla kullanılamıyor, bu yüzden v${available} sürümüne güncellenir.`,
    noteAlsoUpdates: (name, version) =>
        `${name} eklentisini de v${version} sürümüne günceller.`,
    noteAlsoInstalls: (name, version) =>
        `${name} v${version} sürümünü de kurar.`,

    pausedToStayNote: version =>
        `v${version} sürümünde kalmak için güncellemeler duraklatılacak. Yeniden güncelleme almak için bir kanal seç veya "Güncellemelere izin ver" seçeneğini aç.`,
    nothingToInstall: 'Eklentiler zaten kurulu veya uyumlu sürüm yok.',
    installCountTitle: count => `${count} eklenti kurulsun mu?`,
    requiresExtra: name => `${name} ek eklentilere ihtiyaç duyuyor.`,
    requiresExtraOptional: name =>
        `${name} ek eklentilere ihtiyaç duyuyor. İhtiyacın olmayan isteğe bağlı eklentilerin işaretini kaldır.`,
    channelVersionFallback: (name, channelVersion, version) =>
        `${name} v${channelVersion} kurulumunla çalışmıyor, bu yüzden onun yerine v${version} kurulacak.`,
    versionFor: (range, name) => `${name} için ${range}`,
    needsVersions: versions => `Gereken: ${versions}`,
    backToPlugins: 'Eklentilere dön',
    sourceFor: name => `${name} için kaynak`,
    noCompatibleVersion: 'Uyumlu sürüm yok',
    togglesInstalling: 'Bu eklentinin kurulmasını açar veya kapatır',

    replacesInstalled: version =>
        `Bu, kurulu olan ${version} sürümünün yerini alır. Güncelleme yeniden yüklemeden sonra uygulanır.`,
    installFailedTitle: 'Eklenti kurulumu başarısız oldu',
    copyDetails: 'Ayrıntıları kopyala',

    statusPendingReload:
        'Bu eklentide değişikliklerin uygulanması için yeniden yükleme gerekiyor.',
    statusPendingUpdate:
        'Bu eklentide güncellemenin uygulanması için yeniden yükleme gerekiyor.',
    statusUpdatesPaused: 'Bu eklentinin güncellemeleri duraklatıldı.',
    statusError: 'Bu eklentide bir hata var.',
    statusStopped: 'Bu eklenti durduruldu.',
    statusFromComputer: 'Bu eklenti bir bilgisayardan çalışıyor.',
    fromComputer:
        'Bu eklenti, bilgisayar bağlantısıyla bir bilgisayardaki koddan çalışıyor. Bağlantı bitince durur, kapatırsan hemen durur. Ayarları telefonda kalır.',
    fromComputerReplaced:
        'Bu eklenti, bilgisayar bağlantısıyla bir bilgisayardaki koddan, kurulu eklentinin yerine çalışıyor. Bağlantı bitince kurulu eklenti olduğu gibi geri gelir. Bunu kapatırsan kurulu eklenti de kapanır.',
    byAuthor: 'Yazar: {author}',
    showsContacts:
        'Yazarın ve katkıda bulunanların iletişim bilgilerini gösterir',
    contributors: count => `${count} katkıda bulunan`,
    changeVersionOf: name => `${name} eklentisinin sürümünü değiştir`,
    changeRepositoryOf: name => `${name} eklentisinin deposunu değiştir`,
    opensOptions: 'Eklenti seçeneklerini açar',
    opensInstallOptions: 'Kurulum seçeneklerini açar',
    longPressInstallOptions: 'Kurulum seçenekleri için uzun bas',

    tooltipStart: 'Önce eklentinin başlatılması gerekiyor',
    tooltipEssential: "Eklenti, Duskcord'un düzgün çalışması için gerekli",
    tooltipPendingUpdate:
        'Eklentinin bekleyen bir güncellemesi var, uygulamak için yeniden yükle',
    tooltipControlBlocked:
        'Eklenti yeniden yükleme bekliyor veya şu anda başlatılıyor/durduruluyor',

    contributorsOf: name => `${name} eklentisine katkıda bulunanlar`,
    noContactInformation: 'İletişim bilgisi yok.',
    contactsFor: name => `${name} için iletişim bilgileri`,
    profileFailed: 'Kullanıcı profili açılamadı',

    errors: 'Hatalar',
    errorsCount: count => `${count} hata. Kopyalamak için dokun.`,
    status: 'Durum',
    flags: 'Bayraklar',
    internalFlags: 'İç Bayraklar',
    dependencies: 'Bağımlılıklar',
    dependsOnCount: (name, count) => `${name}, ${count} başka eklentiye bağlı`,
    dependenciesOf: name => `${name} eklentisinin bağımlılıkları`,
    unsatisfiedDependenciesOf: name =>
        `${name} eklentisinin karşılanmayan bağımlılıkları`,
    dependents: 'Bağımlı eklentiler',
    dependentsCount: (count, name) =>
        `${count} başka eklenti ${name} eklentisine bağlı`,
    dependentsOf: name => `${name} eklentisine bağlı eklentiler`,
    allowUpdates: 'Güncellemelere izin ver',
    allowUpdatesWarning: name =>
        `Başka eklentiler ${name} eklentisinin daha yeni bir sürümüne ihtiyaç duyarsa güncellenemez`,
    settings: 'Ayarlar',
    stop: 'Durdur',
    start: 'Başlat',
    clearData: 'Verileri Temizle',
    builtIn: 'Yerleşik',
    sideloaded: 'Elle yüklenmiş',
    versionAfterReload: (running, installed) =>
        `v${running} → v${installed}, yeniden yüklemeden sonra`,
    versionUpdatePending: running =>
        `v${running} (güncelleme yeniden yüklemeyi bekliyor)`,

    dependencyRequirement: (version, optional) =>
        `(${version}, ${optional ? 'isteğe bağlı' : 'zorunlu'})`,
    notInstalledRequirement: (id, requirement) =>
        `${id} (kurulu değil) ${requirement}`,

    channel: 'Kanal',
    version: 'Sürüm',
    channelExact: channel => `${channel} (birebir)`,
    selectRepository: 'Depo seç',
    repositoriesServing: name => `${name} eklentisini sunan depolar`,
    noRepositoriesServe: 'Bu eklentiyi sunan depo yok',
    noRepositoriesServeDescription:
        'Onu sunan bir depo ekle veya yeniden denetlemek için yenile.',
    selectChannelOrVersion: 'Bir kanal veya sürüm seç',
    noChannels: 'Bu depoda kanal yok.',
    noVersions: 'Bu depoda sürüm yok.',
    noLongerServed: 'Bu depo artık bu eklentiyi sunmuyor.',
    breaksPlugins: names => `Şunları bozar: ${names}`,
    newestCompatible: 'En yeni uyumlu',
    newestCompatibleDescription:
        'Kanalın, kurulumunla çalışan en yeni sürümünü kurar. Kanal ilerledikçe güncellemeler otomatik olarak kurulur.',
    followChannel: 'Bir kanalı izle',
    followChannelDescription:
        'Kanalın gösterdiği sürümü birebir kurar. Kanal ilerledikçe güncellemeler otomatik olarak kurulur.',
    stayOnVersion: 'Bir sürümde kal',
    stayOnVersionDescription: 'Bu eklentinin güncellemelerini duraklatır.',

    clearDataTitle: 'Eklenti verileri temizlensin mi?',
    clearDataDescription:
        '{name} eklentisinin dosyaları ve ayarları dahil tüm verileri silinecek',
    clear: 'Temizle',
    uninstallTitle: name => `${name} kaldırılsın mı?`,
    uninstallDescription:
        '{name} ve tüm verileri kaldırılacak. Bu işlem geri alınamaz.',
    uninstallUpdatesTitle: name =>
        `${name} eklentisinin güncellemeleri kaldırılsın mı?`,
    uninstallUpdatesDescription:
        '{name} eklentisinin yerleşik sürümü geri yüklenecek. Tüm verileri kaldırılacak. Bu işlem geri alınamaz.',
    uninstallPendingReload:
        'Bu eklenti yeniden yükleme bekliyor. Şimdi kaldırmak istenmeyen yan etkiler bırakabilir.',
    uninstallDisables: name =>
        `Şu eklentiler ${name} eklentisine ihtiyaç duyuyor, bu yüzden devre dışı bırakılacaklar:`,
    removeRepositoryTitle: 'Depo kaldırılsın mı?',
    removeRepositoryDescription: '{name} kaldırılacak.',
    needsOthersTitle: 'Eklenti başka eklentilere ihtiyaç duyuyor',
    needsOthersDescription: count =>
        `{name} eklentisinin çalışması için ${count} başka eklenti gerekiyor. Devam edersen şu eklentiler de etkinleştirilecek:`,
    enableAll: 'Hepsini etkinleştir',
    missingDependenciesTitle: 'Eklentinin eksik bağımlılıkları var',
    missingDependenciesDescription:
        '{name} eklentisi kurulu olmayan eklentilere ihtiyaç duyuyor. Etkinleştirmek için onları depolarından kur.',
    requiresVersion: range => `${range} sürümü gerekiyor`,
    searchForPlugins: 'Eklentileri ara',
    inUseTitle: 'Eklenti şu anda kullanılıyor',
    inUseDescription: 'Başka eklentiler şu anda {name} eklentisini kullanıyor.',
    inUseRequired: 'Ona ihtiyaç duyan eklentiler devre dışı bırakılacak.',
    inUseOptional:
        'Hangi eklentilerin çalışmaya devam edeceğini seç. Bu eklenti olmadan yeniden başlayacaklar.',
    keepRunning: 'Çalışmaya devam etsin',
    togglesOption: label => `"${label}" seçeneğini açar veya kapatır`,
    disableUnusedTitle: 'Kullanılmayan eklentiler devre dışı bırakılsın mı?',
    disableUnusedDescription:
        'Bu eklentiler {name} için etkinleştirilmişti ve artık başka hiçbir eklenti onları kullanmıyor. Devre dışı bırakılacak eklentileri seç.',
    keepAll: 'Hepsi kalsın',
    restartForFeaturesTitle:
        'Özellikler için eklentiler yeniden başlatılsın mı?',
    restartForFeaturesDescription:
        'Bu eklentiler {name} kullanılamazken başlatıldı. Şimdi yeniden başlatırsan yeni özellikler alabilirsin.',
    noThanks: 'Hayır, teşekkürler',
    reloadRequired: 'Yeniden Yükleme Gerekli',
    reloadRequiredDescription:
        'Şu eklentilerde değişikliklerin uygulanması için yeniden yükleme gerekiyor:',
    notNow: 'Şimdi değil',
    failedToStartTitle: 'Eklentiler başlatılamadı',
    failedToStartDescription: 'Şu eklentiler başlatılırken hatayla karşılaştı:',
    viewFailedPlugins: 'Başarısız eklentileri gör',
}

export default tr
