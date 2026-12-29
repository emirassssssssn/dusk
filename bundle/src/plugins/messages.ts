import { defineMessages, defineTranslations } from '@duskcord/utils/intl'

/**
 * Names and descriptions of the plugins that come with Duskcord, by their English text.
 * The loader has plugins of its own, which it names in English.
 *
 * `tests/plugin-texts.test.ts` reads the manifests of both, and fails for a text that is missing here.
 */
export const pluginsTr: Record<string, string> = {
    'Developer Mode': 'Geliştirici Modu',
    'Exposes internal Duskcord APIs for debugging.':
        "Duskcord'un iç API'lerini hata ayıklama için açar.",
    'Plugin API': "Eklenti API'si",
    'Provides the Duskcord plugin API.': "Duskcord eklenti API'sini sağlar.",
    Logging: 'Kayıt Tutma',
    'Logs assisting Duskcord developers.':
        'Duskcord geliştiricilerine yardımcı olan kayıtlar.',
    'No Track': 'İzleme Yok',
    'Disables Discord and Sentry analytics.':
        'Discord ve Sentry analizlerini kapatır.',
    Recovery: 'Kurtarma',
    'Handles errors and provides troubleshooting options for Duskcord.':
        'Hataları ele alır ve Duskcord için sorun giderme seçenekleri sunar.',
    'Clean Links': 'Temiz Bağlantılar',
    'Removes tracking parameters from links in messages you send.':
        'Gönderdiğin mesajlardaki bağlantılardan izleme parametrelerini kaldırır.',
    'No Reply Mention': 'Yanıtta Etiket Yok',
    'Starts replies with the mention turned off. You can still turn it on for each reply.':
        'Yanıtları etiket kapalı olarak başlatır. Her yanıt için yine de açabilirsin.',
    'Plugin Settings': 'Eklenti Ayarları',
    'Plugin management UI for Duskcord.':
        'Duskcord için eklenti yönetimi arayüzü.',
    Settings: 'Ayarlar',
    'Settings UI for Duskcord.': 'Duskcord için ayarlar arayüzü.',
    'Silent Typing': 'Sessiz Yazma',
    Source: 'Kaynak',
    'Hides from others that you are typing.': 'Yazdığını başkalarından gizler.',
    'Staff Settings': 'Personel Ayarları',
    "Allows accessing Discord's Staff Settings.":
        "Discord'un Personel Ayarlarına erişmeyi sağlar.",
    'Support Server': 'Destek Sunucusu',

    // The loader's plugins
    'Disables Discord and Sentry analytics, and other tracking.':
        'Discord ve Sentry analizlerini ve diğer izlemeleri kapatır.',
    'Prevent OTA Updates': 'OTA Güncellemelerini Engelle',
    'Prevents Discord from downloading and running OTA updates.':
        "Discord'un OTA güncellemelerini indirip çalıştırmasını engeller.",
    'Duskcord Plugin API': "Duskcord Eklenti API'si",
    'Provides the host Discord app version.':
        'Ana Discord uygulamasının sürümünü sağlar.',
}

/**
 * Translates the name or the description of a plugin that comes with Duskcord.
 * Texts of other plugins stay as their authors wrote them.
 */
export const translatePlugin = defineTranslations({ tr: pluginsTr })

/** What the plugins that come with Duskcord say by themselves. */
export const en = {
    // Staff Settings
    leaveSettingsToApply: 'Navigate out of Settings to apply changes',
}

export const t = defineMessages(en, {
    tr: {
        leaveSettingsToApply: 'Değişiklikleri uygulamak için Ayarlardan çık',
    },
})
