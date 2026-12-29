package app.duskcord.xposed.intl

/**
 * The texts that the loader shows by itself, without the bundle.
 *
 * A new text has to be added to every language, or the build fails.
 * Diagnostics and error details stay in English, as they are copied for developers.
 */
internal interface Texts {
    // Network
    val blockedTitle: String
    val blockedMessage: String
    val turnOn: String
    val notNow: String
    val foundWay: String
    val restartMessage: String
    val restart: String
    val later: String
    val networkDiagnostics: String
    val checkAgain: String
    val close: String
    val copied: String

    // Recovery
    val reload: String
    val enterRecoveryMode: String
    val recoveryOptions: String
    val errorTitle: String
    val copiedStackTrace: String
    val recovery: String
    val bootedInRecovery: String
    val bootedInRecoveryMessage: String
    val exitRecoveryMode: String
    val keepHolding: String

    // Prevent OTA Updates
    val otaTitle: String
    val otaMessage: String
    val enableAnyway: String
    val cancel: String
}

internal object EnglishTexts : Texts {
    override val blockedTitle = "Discord seems to be blocked here"
    override val blockedMessage = """
        Duskcord couldn't reach Discord on this network. It can try to get through by sending the start of each connection in smaller pieces, or with a decoy that only the filter gets to see.

        • This only changes Discord's own connections, inside this app. It isn't a VPN, and other apps aren't affected.
        • Everything stays encrypted. Duskcord doesn't read your traffic.
        • The names of the servers that Discord connects to are looked up at Cloudflare, Google, or AdGuard, unless it's clear that the network gives the right addresses.

        Only turn this on where you're allowed to. You can change it at any time in Settings > Duskcord > Network.
    """.trimIndent()
    override val turnOn = "Turn on"
    override val notNow = "Not now"
    override val foundWay = "Duskcord found a way to connect"
    override val restartMessage = "Discord has to restart once, so that all of its parts use it."
    override val restart = "Restart"
    override val later = "Later"
    override val networkDiagnostics = "Network Diagnostics"
    override val checkAgain = "Check again"
    override val close = "Close"
    override val copied = "Copied"

    override val reload = "Reload"
    override val enterRecoveryMode = "Enter Recovery Mode"
    override val recoveryOptions = "Duskcord Recovery Options"
    override val errorTitle = "Duskcord Error"
    override val copiedStackTrace = "Copied stack trace"
    override val recovery = "Recovery"
    override val bootedInRecovery = "Booted in Recovery Mode"
    override val bootedInRecoveryMessage = "Duskcord detected consecutive crashes and has booted into Recovery Mode."
    override val exitRecoveryMode = "Exit Recovery Mode"
    override val keepHolding = "Keep holding to trigger Recovery Options..."

    override val otaTitle = "You may not need this plugin"
    override val otaMessage = """
        OTA updates won't break most plugins and will provide you with bug fixes and new features.
        Only use this if you have a plugin that can't run with OTA updates.

        This won't clear downloaded OTA updates, but only prevent them from running.
    """.trimIndent()
    override val enableAnyway = "Enable anyway"
    override val cancel = "Cancel"
}

internal object TurkishTexts : Texts {
    override val blockedTitle = "Discord burada engellenmiş görünüyor"
    override val blockedMessage = """
        Duskcord bu ağda Discord'a ulaşamadı. Her bağlantının başlangıcını daha küçük parçalar hâlinde ya da yalnızca filtrenin gördüğü bir yemle göndererek geçmeyi deneyebilir.

        • Bu yalnızca Discord'un kendi bağlantılarını, bu uygulamanın içinde değiştirir. VPN değildir ve diğer uygulamalar etkilenmez.
        • Her şey şifreli kalır. Duskcord trafiğini okumaz.
        • Discord'un bağlandığı sunucuların adları, ağın doğru adresleri verdiği açık olmadığı sürece Cloudflare, Google veya AdGuard üzerinden aranır.

        Bunu yalnızca izin verilen yerlerde aç. İstediğin zaman Ayarlar > Duskcord > Ağ bölümünden değiştirebilirsin.
    """.trimIndent()
    override val turnOn = "Aç"
    override val notNow = "Şimdi değil"
    override val foundWay = "Duskcord bağlanmanın bir yolunu buldu"
    override val restartMessage = "Discord'un bir kez yeniden başlaması gerekiyor; böylece tüm parçaları bu yolu kullanır."
    override val restart = "Yeniden başlat"
    override val later = "Sonra"
    override val networkDiagnostics = "Ağ Tanılaması"
    override val checkAgain = "Yeniden denetle"
    override val close = "Kapat"
    override val copied = "Kopyalandı"

    override val reload = "Yeniden Yükle"
    override val enterRecoveryMode = "Kurtarma Moduna Gir"
    override val recoveryOptions = "Duskcord Kurtarma Seçenekleri"
    override val errorTitle = "Duskcord Hatası"
    override val copiedStackTrace = "Yığın izi kopyalandı"
    override val recovery = "Kurtarma"
    override val bootedInRecovery = "Kurtarma Modunda Açıldı"
    override val bootedInRecoveryMessage = "Duskcord art arda çökmeler algıladı ve Kurtarma Modunda açıldı."
    override val exitRecoveryMode = "Kurtarma Modundan Çık"
    override val keepHolding = "Kurtarma Seçenekleri için basılı tutmaya devam et..."

    override val otaTitle = "Bu eklentiye ihtiyacın olmayabilir"
    override val otaMessage = """
        OTA güncellemeleri çoğu eklentiyi bozmaz, sana hata düzeltmeleri ve yeni özellikler getirir.
        Bunu yalnızca OTA güncellemeleriyle çalışamayan bir eklentin varsa kullan.

        Bu, indirilmiş OTA güncellemelerini silmez; yalnızca çalışmalarını engeller.
    """.trimIndent()
    override val enableAnyway = "Yine de etkinleştir"
    override val cancel = "İptal"
}
