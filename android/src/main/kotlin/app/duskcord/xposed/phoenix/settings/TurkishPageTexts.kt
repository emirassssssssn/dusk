package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.network.engine.EngineStatus
import app.duskcord.xposed.network.engine.ProxyStatus
import app.duskcord.xposed.phoenix.PhoenixLog
import java.util.Locale

internal object TurkishPageTexts : PageTexts {
    override val code = "tr"
    override val locale: Locale = Locale.forLanguageTag("tr-TR")
    override val back = "Geri"

    // region Rows in Phoenix's settings

    override val plugins = "Eklentiler"
    override fun pluginsEnabled(count: Int, recovery: Boolean) = "$count etkin${if (recovery) " (kurtarma)" else ""}"
    override val themes = "Temalar"
    override val styles = "Stiller"
    override val network = "Ağ"
    override val language = "Dil"
    override val sameAsDiscord = "Discord ile aynı"

    // endregion

    // region The page "Duskcord"

    override val tagline =
        "Telefonundaki Discord için eklentiler ve daha fazlası. emirassn tarafından, Valenced temel alınarak yapıldı."
    override val discordServer = "Discord Sunucusu"
    override val loader = "Yükleyici"
    override val sourceCode = "Kaynak Kodu"
    override val license = "Lisans"
    override val features = "Özellikler"
    override val versions = "Sürümler"
    override val troubleshooting = "Sorun Giderme"
    override val actions = "İşlemler"
    override val developer = "Geliştirici"
    override val crashLog = "Çökme kaydı"
    override val whyDiscordClosed = "Discord neden kapandı"
    override val setupGuide = "Kurulum Rehberi"
    override val setupGuideDescription = "Temayı, eklentileri ve ağ yardımını yeniden seç."
    override val reloadApp = "Uygulamayı Yeniden Yükle"
    override val enterRecoveryMode = "Kurtarma Moduna Gir"
    override val enterRecoveryModeDescription =
        "Duskcord'u bir açılışlığına yalnızca varsayılan eklentilerle çalıştırır. Eklentiler sorun çıkarıyorsa kullan."
    override val inRecoveryMode = "Şu an Kurtarma Modundasın. Çıkmak için yeniden yükle."
    override val unavailableInRecovery = "Kurtarma Modunda kullanılamaz. Çıkmak için yeniden yükle."
    override val console = "Konsol"
    override val consoleDescription = "Uygulamanın ve eklentilerinin kayıtları"
    override val elementInspector = "Öğe denetçisi"
    override val elementInspectorDescription = "Ekranda bir parçaya dokun, adını, stilini ve özelliklerini gör"
    override val modules = "Modüller"
    override val modulesDescription =
        "Uygulamanın kodunda gezin: dosyaları, neyi dışa aktardıkları ve onları neyin kullandığı"
    override val computerLink = "Bilgisayar bağlantısı"
    override val computerLinkDescription = "Konsolu bilgisayarda gör ve oradan kod çalıştır"
    override val logFiles = "Günlük dosyaları"
    override val logFilesDescription = "Kaydedilen günlükler, okumak ya da İndirilenler'e kaydetmek için"
    override val developerMode = "Geliştirici Modu"
    override val developerModeDescription =
        "Duskcord'un iç API'lerini geliştirme amacıyla açar. İstemci modunun fark edilmesini kolaylaştırır. Dikkatli " +
            "kullan."
    override fun developerModeFailed(reason: String) = "Geliştirici Modu değiştirilemedi: $reason"
    override val copied = "Panoya kopyalandı"
    override val phoenixLayer = "Duskcord'un Phoenix katmanı"
    override val notRunning = "Kapalı, çünkü Duskcord'un betik motoru çalışmıyor"
    override val savedForOtherClient = "Burada kaydedilir, şimdilik diğer istemcide çalışır."
    override val onlyInOtherClient = "Şimdilik yalnızca diğer istemcide."

    override fun preferenceLabel(preference: Preference) = when (preference) {
        Preference.CHECK_FOR_UPDATES -> "Güncellemelere kendiliğinden bak"
        Preference.PLUGIN_CARDS -> "Sohbette eklenti kartları"
        Preference.THEME_CARDS -> "Sohbette tema kartları"
        Preference.LEAVE_VOICE_ON_CLOSE -> "Uygulama kapanınca sesten çık"
        Preference.TURN_OFF_BROKEN_PLUGINS -> "Sayfayı bozan eklentileri kapat"
        Preference.SAVE_LOGS -> "Günlükleri dosyaya kaydet"
    }

    override fun preferenceDescription(preference: Preference) = when (preference) {
        Preference.CHECK_FOR_UPDATES -> "Günde bir kez, uygulama açılırken. GitHub'dan küçük bir dosya ister."
        Preference.PLUGIN_CARDS -> "Depolarından birindeki bir eklentinin bağlantısı, düğmeli bir kart olarak görünür."
        Preference.THEME_CARDS ->
            "Kod bloğundaki bir tema ya da depolarından birindeki bir temanın bağlantısı, önizlemeli bir kart olarak " +
                "görünür."
        Preference.LEAVE_VOICE_ON_CLOSE -> "Discord'u son uygulamalardan kaydırıp attığında ses kanalından çıkar."
        Preference.TURN_OFF_BROKEN_PLUGINS ->
            "Bir eklenti bir sayfayı bozduğunda Duskcord onu kapatır ve sayfayı yeniden gösterir."
        Preference.SAVE_LOGS ->
            "Konsolu telefondaki bir dosyaya yazar, çökmeden hemen önceki satırlar da dahil. Token ve şifreler " +
                "yazılmaz."
    }

    // endregion

    // region Updates

    override val updates = "Güncellemeler"
    override fun updateOut(version: String) = "Duskcord $version çıktı"
    override val updatesDescription = "Neler değişti ve Duskcord'un yeni sürümleri"
    override fun installed(version: String) = "Duskcord $version kurulu"
    override val checkingForUpdates = "Güncellemelere bakılıyor..."
    override fun checkFailed(reason: String) = "Güncellemelere bakılamadı. $reason"

    override fun failureReason(reason: String, status: Int?) = when (reason) {
        "timeout" -> "GitHub zamanında yanıt vermedi."
        "http" -> "GitHub $status hatasıyla yanıt verdi."
        "invalid", "too-large" -> "Gelen yanıt bu sürümün okuyabildiği bir güncelleme dosyası değil."
        "unavailable", "refused" -> "Bu derlemede sorulacak bir yer tanımlı değil."
        else -> "GitHub'a bağlantı yok."
    }

    override val notCheckedYet = "Henüz denetlenmedi."
    override fun testBuild(latest: String) = "Bu bir test sürümü, son kararlı sürüm $latest sürümünden daha yeni."
    override val upToDate = "En yeni sürümü kullanıyorsun."
    override val howToUpdate =
        "Launcher yeni sürümü indirir, denetler ve bunun üzerine kurar. Hesabın, ayarların ve eklentilerin kalır."
    override val testBuildBody =
        "Launcher ayarlarında Test sürümleri açık olduğu sürece launcher yeni test sürümlerini getirir."
    override fun lastChecked(time: String) = "Son denetim: $time"
    override val openLauncher = "Launcher'ı aç"
    override val openReleasesPage = "Sayfayı aç"
    override val checkNow = "Şimdi denetle"
    override fun launcherFailed(reason: String) = "Launcher açılamadı. $reason"
    override val launcherMissingTitle = "Launcher bu telefonda yok"
    override val launcherMissingBody =
        "Güncellemeleri launcher kurar. Onu Duskcord'un sürümler sayfasından alabilirsin."
    override val close = "Kapat"
    override fun whatsNewIn(version: String) = "Duskcord $version ile gelenler"
    override val allVersions = "Tüm sürümler"
    override fun releasedOn(day: String) = "Yayın tarihi: $day"
    override val noNotes = "Bu sürüm değişiklik listesi olmadan geldi."
    override val thisVersion = "Bu sürüm"
    override val noChangelog = "Bu sürümün değişiklik listesi yok."
    override val earlierVersions = "Önceki sürümler"
    override fun changeCount(count: Int) = "$count değişiklik"
    override val settings = "Ayarlar"

    override fun changeGroup(group: String) = when (group) {
        "new" -> "Yeni"
        "improved" -> "İyileştirildi"
        "fixed" -> "Düzeltildi"
        else -> group
    }

    // endregion

    // region Network

    override val engineNotRunning = "Ağ motoru çalışmıyor."
    override val engine = "Motor"

    override fun engineStatus(status: EngineStatus) = when (status) {
        EngineStatus.INITIALIZING -> "Başlatılıyor"
        EngineStatus.ACTIVE -> "Etkin"
        EngineStatus.DISABLED -> "Kapalı"
        EngineStatus.PERMISSION_REQUIRED -> "İzin Gerekli"
        EngineStatus.CONNECTION_FAILED -> "Bağlantı Başarısız"
        EngineStatus.UNSUPPORTED_NETWORK -> "Desteklenmeyen Ağ"
    }

    override val connectOnBlocked = "Discord'u engelleyen ağlarda bağlan"
    override val connectOnBlockedDescription =
        "Discord bağlantılarının başlangıcının gönderilme biçimini, yalnızca doğrudan yolun engellendiği yerde " +
            "değiştirir. Diğer uygulamalar etkilenmez."
    override val allowSecureDns = "Güvenli DNS'e izin ver"
    override val allowSecureDnsDescription =
        "Ağ yanlış adresler verdiğinde Discord'un sunucularını Cloudflare, Google veya AdGuard üzerinden arar."
    override val connection = "Bağlantı"
    override val dnsResolution = "DNS çözümleme"
    override val cdn = "Medya (CDN)"
    override fun checkResult(ok: Boolean, durationMs: Long) = "${if (ok) "Tamam" else "Başarısız"}, $durationMs ms"
    override val notChecked = "Denetlenmedi"
    override val lastCheck = "Son denetim"
    override val lastSuccess = "Son başarılı bağlantı"
    override val noneYet = "Henüz yok"
    override val details = "Ayrıntılar"
    override val none = "Yok"
    override val method = "Yöntem"
    override fun alsoWorks(methods: String) = "Burada şunlar da çalışıyor: $methods"
    override val system = "Sistem"
    override fun milliseconds(value: Long) = "$value ms"
    override val firstConnection = "İlk bağlantı"
    override val firstConnectionDescription = "Başlangıçtan bir sunucu yanıt verene kadar"
    override val firstCheck = "İlk denetim"
    override val firstCheckDescription = "Discord bunu yalnızca henüz hiçbir şey bilinmiyorsa bekler"
    override val appProxy = "Uygulama vekili"

    override fun proxyStatus(status: ProxyStatus) = when (status) {
        ProxyStatus.ON -> "Açık"
        ProxyStatus.OFF -> "Kapalı"
        ProxyStatus.REPLACED -> "Başka biri kullanımda"
        ProxyStatus.FAILED -> "Başlatılamadı"
    }

    override val appProxyDescription = "Discord'un bağlantılarını uygulamanın içinde motora getirir"
    override val connections = "Bağlantılar"
    override fun connectionCounts(seen: Int, adjusted: Int, failed: Int) =
        "$seen görüldü, $adjusted ayarlandı, $failed başarısız"
    override fun connectionsDescription(proxied: Int, retried: Int) =
        "Discord başladığından beri. $proxied tanesi vekilden geçti, $retried tanesi başka bir yöntem gerektirdi."
    override val methodsOnNetwork = "Bu ağdaki yöntemler"
    override fun methodSummary(answered: Int, unanswered: Int) = "$answered bağlantı yanıt aldı, $unanswered almadı"
    override fun methodState(score: Int) = when {
        score > 0 -> "Çalışıyor"
        score < 0 -> "Başarısız"
        else -> "Bilinmiyor"
    }

    override fun inUse(state: String) = "$state, kullanımda"
    override val checkAgain = "Yeniden denetle"
    override val copyDiagnostics = "Tanılamayı kopyala"
    override val copyDiagnosticsDescription = "Sunucu adı, adres veya hesap verisi içermez."
    override val log = "Kayıt"
    override fun engineText(text: String) = translateEngineText(text, ENGINE_TEXTS)

    // endregion

    // region Language

    override val languageDescription =
        "Duskcord'un kendi metinlerinin dili. Başkalarının eklentileri kendi dilinde kalır."
    override fun languageFailed(reason: String) = "Dil kaydedilemedi. $reason"

    // endregion

    // region Crash log

    override val loadingCrashLog = "Çökme kaydı yükleniyor..."
    override val crashLogIntro =
        "Çökmeler ve Android'in uygulamayı her kapatışı, en yenisi en üstte. Uygulama kendiliğinden kapanırsa hemen " +
            "ardından burayı aç ve raporu kopyala. Sen kopyalayana kadar her şey bu telefonda kalır."
    override val crashLogOldAndroid =
        "Android 10 ve öncesi bir uygulamanın neden kapandığını bildirmez. Yalnızca Duskcord'un gördüğü çökmeler " +
            "listelenir."
    override val history = "Geçmiş"
    override fun historyWithProblems(count: Int) = "Geçmiş, bakılacak $count kayıt"
    override val nothingYet = "Henüz bir şey yok"
    override val nothingYetDescription = "Kapanmalar gerçekleştikten sonra burada görünür."
    override val refresh = "Yenile"
    override val copyReport = "Raporu kopyala"
    override val copyReportDescription = "Token, e-posta veya bağlantı sorgusu içermez."
    override val clear = "Temizle"
    override val copy = "Kopyala"
    override val clearCrashLogTitle = "Çökme kaydı temizlensin mi?"
    override val clearCrashLogDescription = "Duskcord'un kaydettiği çökmeleri siler ve eski kapanmaları gizler."
    override val cancel = "İptal"

    override val crash = "Çöktü"
    override val crashedJs = "Çöktü, JavaScript hatası"
    override val swipedAway = "Son uygulamalardan kaydırılıp kapatıldı"
    override val whileOpen = "açıkken"
    override val inBackground = "arka plandayken"
    override fun restartedBy(who: String) = "$who yeniden başlattı"
    override fun signal(status: Int) = "Sinyal $status"
    override fun likelyPlugin(id: String) = "Olası neden: $id eklentisi"
    override fun involvedPlugin(id: String) = "Hata veren kodu $id eklentisi çalıştırdı. Neden o olmayabilir."

    override fun exitLabel(reason: String) = when (reason) {
        "exit-self" -> "Kendiliğinden kapandı"
        "signaled" -> "Sistem tarafından sonlandırıldı"
        "low-memory" -> "Android kapattı, bellek az"
        "crash" -> "Çöktü"
        "crash-native" -> "Yerel kodda çöktü"
        "anr" -> "Yanıt vermeyi bıraktı"
        "initialization-failure" -> "Başlatılamadı"
        "permission-change" -> "İzin değişikliğinden sonra kapandı"
        "excessive-resource-usage" -> "Android kapattı, fazla pil veya işlemci kullanımı"
        "user-requested" -> "Sen durdurdun"
        "user-stopped" -> "Görev yöneticisinden durduruldu"
        "dependency-died" -> "Bağlı olduğu bir uygulamayla birlikte kapandı"
        "other" -> "Android kapattı"
        "freezer" -> "Android dondurulmuşken kapattı"
        "package-state-change" -> "Uygulama değiştiği için kapandı"
        "package-updated" -> "Güncelleme için kapandı"
        else -> "Kapandı, nedeni bilinmiyor"
    }

    // endregion

    // region Log files

    override val loading = "Yükleniyor..."
    override val logFilesIntro =
        "Duskcord bunları \"Günlükleri dosyaya kaydet\" açıkken yazar. Uygulamanın her açılışı yeni bir dosya " +
            "başlatır. En yeni 10 dosya, toplam 10 MB'a kadar saklanır."
    override val privacy =
        "Token, şifre, anahtar ve e-posta adresleri gizlenir. Bir günlüğü paylaşmadan önce oku, içinde yine de adlar " +
            "ve mesajlar olabilir."
    override val switchIsOff =
        "Anahtar kapalı, bu yüzden yeni bir şey yazılmıyor. Duskcord ayarlarından \"Günlükleri dosyaya kaydet\" " +
            "anahtarını aç."
    override val files = "Dosyalar"
    override val beingWritten = "Şu an yazılıyor"
    override fun fileDetails(size: String, time: String) = "$size, son satır $time"
    override val noLogFiles = "Henüz günlük dosyası yok."
    override val deleteAll = "Tüm günlük dosyalarını sil"
    override val saveToDownloads = "İndirilenler'e kaydet"
    override val saveToDownloadsDescription =
        "Gönderebileceğin ya da bilgisayarda açabileceğin bir metin dosyası olarak"
    override fun savedTo(path: String) = "Şuraya kaydedildi: $path"
    override fun saveFailed(reason: String) = "Dosya kaydedilemedi. $reason"
    override val storagePermission =
        "Kaydetmek için depolama izni gerekiyor. Android ayarlarından izin ver: Uygulamalar, bu uygulama, İzinler."
    override val copiedEnd = "Pano sınırlı olduğu için dosyanın sonu kopyalandı"
    override val delete = "Sil"
    override fun actionFailed(reason: String) = "Bu işlem olmadı. $reason"
    override val deleteAllTitle = "Tüm günlük dosyaları silinsin mi?"
    override val deleteAllDescription = "Dosyalar kalıcı olarak silinir. Uygulamadaki konsol satırlarını korur."
    override val fileGone = "Dosya artık yok."
    override val shownEnd = "Bu, büyük bir dosyanın sonu. Tamamı için dosyayı İndirilenler'e kaydet."

    // endregion

    // region Console

    override val consoleInPhoenix =
        "Phoenix'in kendi konsolu yok. Bunlar, uygulama açıldığından beri Duskcord'un Phoenix hakkında yazdığı " +
            "satırlar."
    override val allLevels = "Tümü"
    override val errors = "Hatalar"
    override val warnings = "Uyarılar"
    override val info = "Bilgi"
    override fun withCount(label: String, count: Int) = "$label ($count)"
    override fun levelName(level: PhoenixLog.Level) = when (level) {
        PhoenixLog.Level.ERROR -> "Hata"
        PhoenixLog.Level.WARN -> "Uyarı"
        PhoenixLog.Level.INFO -> "Bilgi"
    }

    override val consoleDebug = "Ayrıntı"
    override val noMatch = "Eşleşen satır yok."
    override fun paused(count: Int) = "Duraklatıldı. $count yeni satır bekliyor."
    override val pause = "Duraklat"
    override val resume = "Sürdür"
    override fun entryTitle(level: String, time: String) = "$level, saat $time"
    override fun consoleFileFailed(reason: String) =
        "Günlük dosyasına yazma durdu ($reason). Yeniden denemek için Günlükleri dosyaya kaydet ayarını kapatıp aç."

    override val nothingLogged = "Henüz kayıt yok."
    override val copyShown = "Gösterilen satırları kopyala"
    override val copyShownDescription = "Saatleri ve düzeyleriyle, hata bildirimi için"
    override val clearConsole = "Konsolu temizle"
    override val clearConsoleDescription = "Günlük dosyası satırlarını korur"
    override fun copiedNewest(count: Int) = "Pano sınırlı olduğu için en yeni $count satır kopyalandı"

    // endregion

    // region Plugins

    override val pluginsInPhoenix =
        "Eklentiler henüz Phoenix'te çalışmıyor. Burada değiştirdiklerin, diğer istemci açılınca uygulanır."
    override fun pendingChangesInPhoenix(updates: Int, changes: Int): String {
        val parts = buildList {
            if (updates > 0) add("$updates eklenti güncellemesi")
            if (changes > 0) add("$changes eklenti değişikliği")
        }
        return "${parts.joinToString(" ve ")} diğer istemci açılınca uygulanacak."
    }
    override val recoveryMode = "Kurtarma Modu"
    override val recoveryModeDescription =
        "Şu an varsayılan eklentilerle çalışıyorsun. Kurtarma Modunda ek eklentiler başlatılamaz.\n\n" +
            "Soruna yol açıyor olabilecek eklentileri devre dışı bırak veya kaldır, ardından Kurtarma Modundan " +
            "çıkmak için uygulamayı yeniden yükle."
    override val exitRecoveryMode = "Kurtarma Modundan Çık"
    override val browsePlugins = "Eklentilere Göz At"
    override val filterAndSort = "Filtrele ve Sırala"
    override val filterBy = "Filtre ölçütü"

    override fun filterLabel(kind: PluginFilterKind) = when (kind) {
        PluginFilterKind.ENABLED -> "Etkin"
        PluginFilterKind.DISABLED -> "Devre dışı"
        PluginFilterKind.HAS_ERRORS -> "Hatası var"
        PluginFilterKind.PENDING_RELOAD -> "Yeniden yükleme bekliyor"
        PluginFilterKind.PENDING_UPDATE -> "Güncelleme bekliyor"
        PluginFilterKind.CONFIGURABLE -> "Yapılandırılabilir"
        PluginFilterKind.INTERNAL -> "Yerleşik"
    }

    override fun filterDescription(kind: PluginFilterKind) = when (kind) {
        PluginFilterKind.CONFIGURABLE -> "Açılıp kapatılabilir veya yapılandırılabilen ayarları vardır."
        PluginFilterKind.INTERNAL -> "Duskcord ile birlikte gelir."
        else -> null
    }
    override val matchAll = "Tümü eşleşsin"
    override val matchAllDescription = "Eklentilerin görünmesi için seçili tüm filtrelerle eşleşmesi gerekir."
    override val sortBy = "Sıralama ölçütü"

    override fun sortLabel(sort: PluginSort) = when (sort) {
        PluginSort.NAME -> "Ad"
        PluginSort.ENABLED_FIRST -> "Önce etkin olanlar"
    }
    override val reverseResults = "Sonuçları ters çevir"
    override val noPluginsFound = "Eklenti bulunamadı. Aramanı veya filtrelerini değiştirmeyi dene."
    override val statusPendingReload = "Bu eklentide değişikliklerin uygulanması için yeniden yükleme gerekiyor."
    override val statusPendingUpdate = "Bu eklentide güncellemenin uygulanması için yeniden yükleme gerekiyor."
    override val statusUpdatesPaused = "Bu eklentinin güncellemeleri duraklatıldı."
    override val statusError = "Bu eklentide bir hata var."
    override fun contributors(count: Int) = "$count katkıda bulunan"
    override fun errorsCount(count: Int) = "$count hata. Kopyalamak için dokun."
    override fun dependenciesOf(name: String) = "$name eklentisinin bağımlılıkları"
    override fun unsatisfiedDependenciesOf(name: String) = "$name eklentisinin karşılanmayan bağımlılıkları"
    override fun dependentsOf(name: String) = "$name eklentisine bağlı eklentiler"
    override fun versionAfterReload(running: String, installed: String) =
        "v$running → v$installed, yeniden yüklemeden sonra"
    override fun versionUpdatePending(running: String) = "v$running (güncelleme yeniden yüklemeyi bekliyor)"
    override val channel = "Kanal"
    override val tooltipEssential = "Eklenti, Duskcord'un düzgün çalışması için gerekli"
    override fun byAuthor(author: String) = "Yazar: $author"
    override val repository = "Depo"
    override val builtIn = "Yerleşik"
    override val sideloaded = "Elle yüklenmiş"
    override val pluginVersion = "Sürüm"
    override val allowUpdates = "Güncellemelere izin ver"
    override fun allowUpdatesWarning(name: String) =
        "Başka eklentiler $name eklentisinin daha yeni bir sürümüne ihtiyaç duyarsa güncellenemez"
    override val advanced = "Gelişmiş"
    override val status = "Durum"
    override val flags = "Bayraklar"
    override val internalFlags = "İç Bayraklar"
    override val dependencies = "Bağımlılıklar"
    override fun dependsOnCount(name: String, count: Int) = "$name, $count başka eklentiye bağlı"
    override val dependents = "Bağımlı eklentiler"
    override fun dependentsCount(count: Int, name: String) = "$count başka eklenti $name eklentisine bağlı"
    override fun dependencyRequirement(version: String, optional: Boolean) =
        "($version, ${if (optional) "isteğe bağlı" else "zorunlu"})"
    override fun notInstalledRequirement(id: String, requirement: String) = "$id (kurulu değil) $requirement"
    override val clearData = "Verileri Temizle"
    override val clearDataTitle = "Eklenti verileri temizlensin mi?"
    override fun clearDataDescription(name: String) =
        "$name eklentisinin dosyaları ve ayarları dahil tüm verileri silinecek"
    override val uninstall = "Kaldır"
    override val uninstallUpdates = "Güncellemeleri kaldır"
    override fun uninstallTitle(name: String) = "$name kaldırılsın mı?"
    override fun uninstallDescription(name: String) = "$name ve tüm verileri kaldırılacak. Bu işlem geri alınamaz."
    override fun uninstallUpdatesTitle(name: String) = "$name eklentisinin güncellemeleri kaldırılsın mı?"
    override fun uninstallUpdatesDescription(name: String) =
        "$name eklentisinin yerleşik sürümü geri yüklenecek. Tüm verileri kaldırılacak. Bu işlem geri alınamaz."
    override fun uninstallDisables(name: String) =
        "Şu eklentiler $name eklentisine ihtiyaç duyuyor, bu yüzden devre dışı bırakılacaklar:"
    override val missingDependenciesTitle = "Eklentinin eksik bağımlılıkları var"
    override fun missingDependenciesDescription(name: String) =
        "$name eklentisi kurulu olmayan eklentilere ihtiyaç duyuyor. Etkinleştirmek için onları depolarından kur."
    override val gotIt = "Anladım"
    override val needsOthersTitle = "Eklenti başka eklentilere ihtiyaç duyuyor"
    override fun needsOthersDescription(name: String, count: Int) =
        "$name eklentisinin çalışması için $count başka eklenti gerekiyor. " +
            "Devam edersen şu eklentiler de etkinleştirilecek:"
    override val enableAll = "Hepsini etkinleştir"
    override val inUseTitle = "Eklenti şu anda kullanılıyor"
    override fun inUseDescription(name: String) = "Başka eklentiler şu anda $name eklentisini kullanıyor."
    override val inUseRequired = "Ona ihtiyaç duyan eklentiler devre dışı bırakılacak."
    override val disable = "Devre dışı bırak"
    override val proceed = "Devam"
    override val disableUnusedTitle = "Kullanılmayan eklentiler devre dışı bırakılsın mı?"
    override fun disableUnusedDescription(name: String) =
        "Bu eklentiler $name için etkinleştirilmişti ve artık başka hiçbir eklenti onları kullanmıyor. " +
            "Devre dışı bırakılacak eklentileri seç."
    override val keepAll = "Hepsi kalsın"
    override fun requiresVersion(range: String) = "$range sürümü gerekiyor"
    override fun pluginText(text: String) = PLUGIN_TEXTS[text] ?: text

    // endregion

    // region Themes

    override val themesInPhoenix =
        "Bir temanın renklerini Duskcord'un betikleri hazırlar ve onlar burada kapalı. Şimdi seçtiğin tema, diğer " +
            "istemci onunla bir kez açıldıktan sonra Phoenix'te görünür."
    override val addedThemeInPhoenix =
        "Eklediğin bir tema yalnızca diğer istemcide seçilebilir, orada onu kaydedebilir ya da geri dönebilirsin."
    override val discordColors = "Discord'un kendi renkleri"
    override val discordColorsDescription = "Discord'un görünüm ayarlarındaki tema, değişiklik olmadan"
    override fun themeBy(author: String) = "Yapan: $author"
    override fun themeVersion(version: String) = "Sürüm $version"
    override val remove = "Kaldır"
    override fun removeThemeTitle(name: String) = "$name kaldırılsın mı?"
    override val removeThemeBody = "Tema ve ayarları silinir. Daha sonra yeniden ekleyebilirsin."
    override val cancelChange = "Vazgeç"
    override val themeCopied = "Tema metin olarak kopyalandı"
    override val hasStyles = "Bu tema uygulamanın bazı parçalarını stillerle de değiştirir."
    override val stylesOff =
        "Stiller kapalı, bu yüzden bu temanın stilleri görünmüyor. Stiller sayfasından açabilirsin."
    override fun fromRepository(name: String) = "$name deposundan"
    override val fromClipboard = "Panodan eklendi"
    override val fromFile = "Dosyadan eklendi"
    override val fromChat = "Bir mesajdan eklendi"
    override val builtInThemes = "Duskcord'un temaları"
    override val addedByYou = "Eklediklerin"
    override val noAddedThemes =
        "Eklediğin temalar burada görünür. Depolarındaki temalara göz at ya da bir temayı metin olarak ekle."
    override val browseThemes = "Temalara göz at"
    override val browseThemesDescription = "Depolarındaki temalar, önizlemeleriyle"
    override val addTheme = "Tema ekle"
    override val addFromClipboard = "Panodan ekle"
    override val addFromClipboardDescription =
        "Önce bir temanın metnini kopyala. Temalar yalnızca veridir: renkler, ayarlar ve stiller. Kod çalıştıramazlar."
    override val addFromFile = "Dosyadan ekle"
    override val addFromFileDescription = "Bu telefonda JSON dosyası olarak kayıtlı bir tema"
    override val themesReloadApp = "Uygulamayı yeniden yükle"
    override val themesReloadAppDescription = "Bazı yerler renklerini yalnızca Discord başlarken değiştirir"
    override val otherActions = "Diğer"
    override val themeSettings = "Tema ayarları"
    override fun themeDescription(text: String) = THEME_DESCRIPTIONS[text] ?: text

    // endregion

    // region Styles

    override val stylesIntro =
        "Kurallar uygulamanın parçalarını seçer ve görünüşlerini değiştirir: boşluk, köşe, boyut, renk, ya da " +
            "gizleme. Değişiklik hemen görünür, üstteki çubuk onu kaydeder."
    override val stylesInPhoenix = "Stiller henüz Phoenix'te görünmüyor. Kuralların diğer istemcide çalışır."
    override val useStyles = "Stilleri kullan"
    override val useStylesDescription = "Kapalıyken Discord her zamanki gibi görünür."
    override val stylesOnInOtherClient =
        "Stiller yalnızca diğer istemcide açılabilir, orada üstteki çubuk bunu geri alabilir."
    override val yourRules = "Kuralların"
    override val themeSettingsInOtherClient = "Bu temanın ayarları şimdilik diğer istemcide değiştirilebilir."
    override val stylesRecovery =
        "Kurtarma modunda stiller kapalı. Kurallarını burada yine de düzeltebilirsin, normal açılıştan sonra açana " +
            "kadar kapalı kalırlar."
    override val pickPart = "Öğe seç"
    override val addExample = "Örnek ekle"
    override val paste = "Yapıştır"
    override val stylesCopied = "Kurallar kopyalandı"
    override val clearRulesTitle = "Tüm kurallar silinsin mi?"
    override val clearRulesBody = "Bu işlem geri alınamaz."
    override val howTo = "Kurallar nasıl yazılır"
    override val howToParts =
        "Bir öğe seç. Kural onun adıyla başlar, örneğin ChannelHeader. Tek başına bir ad o türden her parçayı alır. " +
            "Arada boşluk olan iki ad, ilkinin içindeki ikinciyi alır."
    override val howToProps =
        "{ } içine her özelliği, iki nokta ve değeri yaz, sonuna noktalı virgül koy. Boyutlar piksel cinsindendir, " +
            "örneğin 8 ya da 8px."
    override val howToAttributes =
        "[ ] parçayı özelliklerine göre seçer, örneğin [accessibilityLabel=\"Search\"]. " +
            "[user.id=@me] senin kendi kimliğin demektir."
    override val howToMessages =
        "message kuralları sohbetteki mesajları değiştirir: background, border-left-color, color, link-color, " +
            "name-color, timestamp-color ve attachment-opacity. Ardına :self, :mentioned, :bot, [author=\"ID\"], " +
            "[channel=\"ID\"] ya da [guild=\"ID\"] ekle."
    override val howToColors =
        "Renkler: #5865f2, red, rgb(), hsl(), ya da temanın bir rengi için theme(TEXT_MUTED). " +
            "theme(TEXT_MUTED, 50%) rengin saydamlığının yarısını alır."

    // endregion

    override val pluginUpdates = "Eklenti güncellemeleri"
    override val fetching = "Getiriliyor..."
    override val licenseFailed = "Lisans yüklenemedi."

    override val pagesOff =
        "Duskcord bölümü ayarlardayken Phoenix kapandı. Bölüm, Duskcord'un bir sonraki güncellemesine kadar " +
            "gösterilmeyecek."
    override val themesOff =
        "Duskcord ekranlarda bir tema gösterirken Phoenix kapandı. Temalar, Duskcord'un bir sonraki güncellemesine " +
            "kadar Phoenix'in ekranlarında gösterilmeyecek."
    override val styleRulesOff =
        "Yeni stiller ekrandayken Phoenix kapandı, bu yüzden Duskcord o stilleri Phoenix'in ekranlarında kapattı. " +
            "Yeniden denemek için stil sayfanı değiştir ya da stilleri ekleyen eklentiyi kapat."
    override val messagesOff =
        "Eklentiler mesajlarına bakarken Phoenix kapandı. Eklentiler, Duskcord'un bir sonraki güncellemesine kadar " +
            "Phoenix'te mesajlara dokunmayacak."
    override val screensOff =
        "Eklentiler ekranları değiştirirken Phoenix kapandı. Eklentiler, Duskcord'un bir sonraki güncellemesine " +
            "kadar Phoenix'in kendi ekranlarına dokunmayacak."
    override val engineOff =
        "Duskcord eklentileri çalıştırırken Phoenix kapandı, bu yüzden eklentiler Phoenix'te şimdi kapalı. " +
            "Ayarlar > Duskcord bölümünden yeniden açabilirsin."
    override val engineStopped =
        "Duskcord eklentileri Phoenix'te bir hata yüzünden durdu. Yeniden başlatmak için Discord'u kapatıp aç."
    override val engineOffTitle = "Eklentiler Phoenix'te kapalı"
    override val engineOffHint = "Duskcord eklentileri çalıştırırken Phoenix kapandı. Yeniden açmak için dokun."
    override val engineOnTitle = "Eklentiler yeniden açılsın mı?"
    override val engineOnMessage =
        "Discord yeniden başlar. Duskcord eklentileri çalıştırırken Phoenix tekrar kapanırsa eklentiler yine kapanır."
    override val engineOnConfirm = "Aç ve yeniden başlat"

    /**
     * Names and descriptions of the plugins that come with Duskcord, as `pluginsTr` in `bundle/src/plugins/messages.ts`
     * has them. `BundleTextsTest` fails when the two differ.
     */
    internal val PLUGIN_TEXTS = mapOf(
        "Developer Mode" to "Geliştirici Modu",
        "Exposes internal Duskcord APIs for debugging." to "Duskcord'un iç API'lerini hata ayıklama için açar.",
        "Plugin API" to "Eklenti API'si",
        "Provides the Duskcord plugin API." to "Duskcord eklenti API'sini sağlar.",
        "Logging" to "Kayıt Tutma",
        "Logs assisting Duskcord developers." to "Duskcord geliştiricilerine yardımcı olan kayıtlar.",
        "No Track" to "İzleme Yok",
        "Disables Discord and Sentry analytics." to "Discord ve Sentry analizlerini kapatır.",
        "Recovery" to "Kurtarma",
        "Handles errors and provides troubleshooting options for Duskcord." to
            "Hataları ele alır ve Duskcord için sorun giderme seçenekleri sunar.",
        "Clean Links" to "Temiz Bağlantılar",
        "Removes tracking parameters from links in messages you send." to
            "Gönderdiğin mesajlardaki bağlantılardan izleme parametrelerini kaldırır.",
        "No Reply Mention" to "Yanıtta Etiket Yok",
        "Starts replies with the mention turned off. You can still turn it on for each reply." to
            "Yanıtları etiket kapalı olarak başlatır. Her yanıt için yine de açabilirsin.",
        "Plugin Settings" to "Eklenti Ayarları",
        "Plugin management UI for Duskcord." to "Duskcord için eklenti yönetimi arayüzü.",
        "Settings" to "Ayarlar",
        "Settings UI for Duskcord." to "Duskcord için ayarlar arayüzü.",
        "Silent Typing" to "Sessiz Yazma",
        "Source" to "Kaynak",
        "Hides from others that you are typing." to "Yazdığını başkalarından gizler.",
        "Staff Settings" to "Personel Ayarları",
        "Allows accessing Discord's Staff Settings." to "Discord'un Personel Ayarlarına erişmeyi sağlar.",
        "Support Server" to "Destek Sunucusu",
        "Disables Discord and Sentry analytics, and other tracking." to
            "Discord ve Sentry analizlerini ve diğer izlemeleri kapatır.",
        "Prevent OTA Updates" to "OTA Güncellemelerini Engelle",
        "Prevents Discord from downloading and running OTA updates." to
            "Discord'un OTA güncellemelerini indirip çalıştırmasını engeller.",
        "Duskcord Plugin API" to "Duskcord Eklenti API'si",
        "Provides the host Discord app version." to "Ana Discord uygulamasının sürümünü sağlar.",
    )

    /**
     * Descriptions of Duskcord's themes, as `descriptionsTr` in `bundle/src/themes/messages.tr.ts` has them.
     * `BundleTextsTest` fails when the two differ.
     */
    internal val THEME_DESCRIPTIONS = mapOf(
        "Lavender on a dusk sky, like the logo" to "Alacakaranlık göğünde lavanta, logodaki gibi",
        "Dark blue with a bright teal" to "Parlak turkuazlı koyu mavi",
        "The sky right after sunset" to "Gün batımından hemen sonraki gökyüzü",
        "A quiet forest green" to "Sakin bir orman yeşili",
        "Warm brown with glowing orange" to "Parlayan turuncuyla sıcak kahverengi",
        "Dark plum with pink blossoms" to "Pembe çiçekli koyu mürdüm",
        "Pure black for OLED screens, with mint" to "OLED ekranlar için saf siyah, nane yeşiliyle",
        "Light and warm, like a book" to "Açık ve sıcak, bir kitap gibi",
        "Light and cool, like a winter morning" to "Açık ve serin, bir kış sabahı gibi",
    )

    /**
     * What the network engine says, as `nativeTr` in `bundle/src/plugins/start/settings/messages.tr.ts` has it.
     * `BundleTextsTest` fails when the two differ.
     */
    internal val ENGINE_TEXTS = mapOf(
        "Starting" to "Başlatılıyor",
        "Stopped" to "Durduruldu",
        "The check failed unexpectedly" to "Denetim beklenmedik biçimde başarısız oldu",
        "Turned off in the settings" to "Ayarlardan kapatıldı",
        "There's no network connection" to "Ağ bağlantısı yok",
        "This network wants you to sign in first" to "Bu ağ önce oturum açmanı istiyor",
        "Checking the connection to Discord" to "Discord'a bağlantı denetleniyor",
        "Helping you connect on a network that blocks Discord" to
            "Discord'u engelleyen bir ağda bağlanmana yardım ediyor",
        "Not needed, as Discord can be reached directly" to "Gerekli değil, çünkü Discord'a doğrudan ulaşılabiliyor",
        "This network has no internet access" to "Bu ağın internet erişimi yok",
        "This network blocks Discord in a way that the engine can't get around" to
            "Bu ağ Discord'u motorun aşamadığı bir biçimde engelliyor",
        "The address couldn't be looked up" to "Adres bulunamadı",
        "The server couldn't be reached" to "Sunucuya ulaşılamadı",
        "The connection was closed while it was being secured" to "Bağlantı güvenli hâle getirilirken kapatıldı",
        "The server didn't answer while the connection was being secured" to
            "Bağlantı güvenli hâle getirilirken sunucu yanıt vermedi",
        "Something else answered in the server's place, with an invalid certificate" to
            "Sunucunun yerine başka bir şey, geçersiz bir sertifikayla yanıt verdi",
        "The server sent an unexpected answer" to "Sunucu beklenmeyen bir yanıt gönderdi",
        "This device's TLS stack doesn't let the engine adjust connections" to
            "Bu cihazın TLS yığını motorun bağlantıları ayarlamasına izin vermiyor",
        "Cancelled" to "İptal edildi",
    )
}
