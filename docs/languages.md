# Languages

Duskcord shows its own texts in English or Turkish. It follows the language of Discord, and users can choose another one in **Settings > Duskcord > Language**.

This page explains how the texts work, how to add texts, and how to add a language.

## What is translated

| Part | Where its texts are |
| --- | --- |
| Everything that Duskcord draws inside Discord | `messages.ts` files in `bundle/` |
| Dialogs that the Android loader shows by itself | `android/src/main/kotlin/app/duskcord/xposed/intl/Texts.kt` |
| The launcher | Android resources, `launcher/src/main/res/values-tr/` |

The launcher is its own app, so it follows the language of the phone. The iOS loader shows its own dialogs in English for now.

Some texts stay in English on purpose: logs, the network diagnostics, the crash report, and error details. People copy them for developers, who have to be able to read them.

Plugins and themes from other people stay in the language that their authors wrote them in.

## Which language is used

1. The language the user chose in the settings.
2. Else the language of Discord, if Duskcord has texts in it.
3. Else English.

The bundle keeps both in `files/duskcord/language.json`, so the right texts are there before Discord says its language:

```json
{ "format": 1, "chosen": null, "discord": "tr" }
```

The Android loader reads the same file for its dialogs. The file is missing until Discord has started once. Then the loader uses the language of the phone, as it may have to ask about the network before anyone can log in.

## Texts in the bundle

The code is in `bundle/lib/utils/src/intl.ts` (`@duskcord/utils/intl`). The parts for components are in `intl/react.ts` (`@duskcord/utils/intl/react`). Each part of the app has two files next to its code:

```ts
// messages.ts
import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    save: 'Save',
    found: (count: number) => `${count} found`,
}

export const t = defineMessages(en, { tr })
```

```ts
// messages.tr.ts
import type { Translation } from '@duskcord/utils/intl'
import type { en } from './messages'

const tr: Translation<typeof en> = {
    save: 'Kaydet',
    found: count => `${count} bulundu`,
}

export default tr
```

The code then reads `t.save` and `t.found(3)`.

- **English is the source.** A text that is missing in another language is a type error, and a test fails for it too.
- **Read a text when it is shown.** `t.save` gives the text in the language of that moment. A constant at the top of a file would keep the language the app started with, so make it a function: `const label = () => t.save`.
- **Screens follow a change.** Call `useLanguage()` from `@duskcord/utils/intl/react` in a screen, and it renders again when the language changes. Rows in Discord's settings use `useTitle: () => t.save`.
- **Plurals and word order belong in the message.** Write a function for a text with a number, as languages form plurals in other ways.
- **A part of a sentence that looks different** goes through `fill` from `@duskcord/utils/intl/react`, so that each language can put it where it belongs:

  ```tsx
  // 'Used by {name}.' in English, '{name} kullanıyor.' in Turkish
  <Text>{fill(t.usedBy, { name: <Text variant="text-md/bold">{name}</Text> })}</Text>
  ```

- **Texts that leave the app stay in English.** `inLanguage('en', () => report())` makes a text in English whatever the language is.
- **Message files import nothing else.** Duskcord reads texts before React is there. So `intl.ts` and the `messages` files must not import React, or anything that imports it. A test checks this.

### Texts that are made elsewhere

The loader names its network states in English, and the plugins and themes that come with Duskcord have English names in their manifests. `defineTranslations` translates such a text by its English wording, and gives back any other text as it is:

```ts
export const translatePlugin = defineTranslations({
    tr: { 'Silent Typing': 'Sessiz Yazma' },
})
```

Tests read the loader's code and the manifests, and fail when one of these texts has no translation.

## Texts in the Android loader

`Texts.kt` has an interface with one value for each text, and one object for each language. A new text has to be added to every language, or the build fails. Code reads `LoaderTexts.current` once for each dialog.

## Add a language

1. Add it to `Languages` in `bundle/lib/utils/src/intl.ts`, by the code that Discord uses for it, with its own name: `de: 'Deutsch'`.
2. Add a `messages.<code>.ts` next to every `messages.ts`, and pass it to `defineMessages`. The type check lists every text that is missing.
3. Add the language to the tables of `defineTranslations`.
4. Add an object to `Texts.kt` and an entry to `Language` in `Language.kt`.
5. Add `values-<code>/strings.xml` to the launcher.
6. Run the tests of the bundle and of Android.

## Plugins

A plugin can use the same functions, see [Plugins](plugins.md#languages).

## Tests

| Test | What it checks |
| --- | --- |
| `bundle/lib/utils/src/intl.test.ts`, `intl/react.test.ts` | The functions |
| `bundle/src/intl/tests/store.test.ts` | The saved language and following Discord |
| `bundle/src/intl/tests/translations.test.ts` | Every text has a translation that keeps its values, its marks, and how it ends. Message files import nothing else. |
| `bundle/src/plugins/start/settings/tests/native-texts.test.ts` | The loader's network texts |
| `bundle/src/plugins/tests/plugin-texts.test.ts` | Names and descriptions of the plugins that come with Duskcord |
| `bundle/src/themes/tests/messages.test.ts` | Descriptions of the themes that come with Duskcord |
| `android/src/test/kotlin/app/duskcord/xposed/intl/LanguageTest.kt` | Which language the loader uses |
