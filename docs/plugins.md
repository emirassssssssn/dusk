# Plugins

Duskcord loads two kinds of plugins:

- **Built-in plugins** are part of the bundle, in `bundle/src/plugins`.
- **External plugins** are ZIP files. You install them from a file or from a repository. Their sources are in `bundle/plugins`.

This page explains how to write, build, install, publish, and review an external plugin.

## Built-in plugins

Switch them on in Discord under **Settings** > **Plugins** (in the **Duskcord** section).

| Plugin | What it does | Default |
| --- | --- | --- |
| Silent Typing | Hides from others that you are typing | Off |
| No Reply Mention | Starts replies with the mention turned off | Off |
| Clean Links | Removes tracking parameters, such as `utm_source` and YouTube's `si`, from links in messages you send or edit | Off |
| Staff Settings | Opens Discord's staff settings | On |
| No Track | Blocks Discord's analytics and Sentry | On |

## Write a plugin

You need [Deno](https://deno.land) in the version of `bundle/.dvmrc`. Run every command in the `bundle` folder, and run `deno install` first.

1. Create a folder in `bundle/plugins`, such as `bundle/plugins/typing-log`.
2. Add `manifest.json` and `index.ts` (or `index.tsx`).
3. Run `deno x tsc --noEmit -p plugins` to check the types.
4. Run `deno run plugins` to build every plugin, or `deno run plugins typing-log` to build one.

The result is `dist/plugins/<id>-<version>.zip`.

To try a plugin on an Android phone while you write it, run it over the [computer link](developer-tools.md#plugins-from-the-computer) with `.watch`. The phone runs it again each time you save a file, without a ZIP file.

`bundle/plugins/text-replace` is a complete example. It changes sent messages, stores its settings, and has a settings page.

### manifest.json

```json
{
  "format": 1,
  "id": "yourname.typing-log",
  "name": "Typing Log",
  "description": "Writes to the log when you type.",
  "author": "yourname <123456789012345678> (https://example.com \"Website\")",
  "icon": "KeyboardIcon",
  "version": "1.0.0",
  "dependencies": {
    "duskcord.api": { "version": ">=1.1 <2" },
    "discord": { "version": "*" }
  }
}
```

| Key | Rules |
| --- | --- |
| `id` | Letters, digits, dots, and dashes. Never change it, as settings and updates belong to it. |
| `author` | A name, then Discord user IDs and links if you want. `contributors` is a list of the same. |
| `icon` | The name of a picture in Discord, or a `data:` URL up to 128 KB. Web addresses do not work. |
| `version` | Numbers with dots. A label such as `1.2.0-beta1` marks a version before `1.2.0`. |
| `dependencies` | `duskcord.api` and `discord` are required. Other entries are plugin IDs. Ranges use `<`, `<=`, `=`, `>=`, and `>`, or `*` for any version. `"optional": true` is allowed for other plugins. |
| `tags` | If you want: up to 8 words that sort the plugin in the store, such as `chat`. Lowercase letters, digits, and dashes, up to 24 characters. |
| `screenshots` | If you want: up to 4 PNG, JPEG, WebP, or GIF files in the folder of the plugin, such as `screenshots/chat.png`, of up to 1 MB each. The store shows them on the page of the plugin. |

Only the index of the repository gets `tags` and `screenshots`, not the ZIP file.

The current version of `duskcord.api` is in `gradle/libs.versions.toml` (`apiVersion`).

### index.ts

```ts
import { withProps } from '@duskcord/modules/finders/filters'
import { lazyModule } from '@duskcord/utils/modules/lazy'

export default plugin({
    start({ cleanup, logger }) {
        logger.log('Hello!')

        const Typing = lazyModule(
            withProps<{
                startTyping(channelId: string): void
            }>('startTyping'),
        )

        cleanup(
            Typing.after('startTyping', result => {
                logger.log('Typing...')
                return result
            }),
        )
    },
})
```

`plugin` and `duskcord` are always there, without an import.

What `logger` writes shows in the console of Duskcord, with the ID of your plugin. [developer-tools.md](developer-tools.md) explains the console.

`lazyModule(filter)` finds one of Discord's modules and changes it as soon as Discord loads it:

- `before(name, hook)` changes the arguments. The hook returns the new ones.
- `after(name, hook)` changes the result. The hook returns the new one.
- `instead(name, hook)` replaces the function. The hook gets the arguments and the original function.

Each returns a function that undoes the change. Pass it to `cleanup`, so the plugin can stop without a restart.

### Stages

| Function | When it runs |
| --- | --- |
| `preInit` | Before Discord's first module. Only `modules`, `patcher`, `plugins`, `assets`, and most of `utils` work. |
| `init` | After Discord's first module |
| `start` | When Discord shows its first screen. Use this one unless you need to be earlier. |
| `stop` | When the user switches the plugin off, before the functions passed to `cleanup` |

If you switch a plugin on while Discord runs, all stages run one after the other.

**Do not read the API outside of these functions.** The file itself runs before most of the API exists:

```ts
import { Design } from '@duskcord/discord/design'

// Wrong. Fails with "Cannot access Discord.design API before the init phase".
const { Button } = Design

// Right. Reads it when the component renders.
const Settings = () => <Design.Button text="OK" />
```

### Settings

```tsx
export default plugin<{ jsonStorage: { loud: boolean } }>({
    jsonStorage: { load: true, default: { loud: false } },
    start({ jsonStorage, logger }) {
        logger.log(jsonStorage.cache?.loud)
    },
    SettingsComponent: ({ api }) => {
        const settings = api.jsonStorage.use()
        return (
            <Design.TableSwitchRow
                label="Loud"
                value={settings?.loud ?? false}
                onValueChange={loud => api.jsonStorage.set({ loud })}
            />
        )
    },
})
```

Keep the text of a text input in React's state, and save it from there. `bundle/plugins/text-replace/Settings.tsx` shows how.

### Settings without a page of your own

Describe your settings, and Duskcord draws the page, checks the values and saves them in the plugin's `settings.json`:

```ts
import { defineSettings, field } from '@duskcord/settings'

const settings = defineSettings({
    isLoud: field.toggle({ label: 'Loud', default: false }),
    volume: field.slider({
        label: 'Volume',
        default: 50,
        min: 0,
        max: 100,
        step: 5,
        format: value => `${value} %`,
        isVisible: values => values.isLoud,
    }),
    look: field.section('Look'),
    size: field.select({
        label: 'Size',
        default: 'medium',
        options: [
            { value: 'small', label: 'Small' },
            { value: 'medium', label: 'Medium' },
        ],
    }),
    words: field.list({ label: 'Words to watch', default: [], maxItems: 20 }),
})

export default plugin<{ settings: typeof settings }>({
    settings,
    start({ settings, cleanup, logger }) {
        logger.log(settings.get('size')) // 'small' | 'medium'

        cleanup(settings.onChange('volume', volume => logger.log(volume)))
    },
})
```

| Field | What the user sees | Value |
| --- | --- | --- |
| `field.toggle` | A switch | `boolean` |
| `field.text` | A text field, with `maxLength`, `isSecret`, `isMultiline` and `validate` | `string` |
| `field.number` | A number with a plus and a minus button | `number` |
| `field.slider` | A slider between `min` and `max` | `number` |
| `field.select` | One choice from a list | One of the `value`s |
| `field.multiSelect` | Any number of choices | A list of `value`s |
| `field.color` | A color, with `presets` to tap | `#rrggbb` |
| `field.list` | Short texts that the user adds and removes | `string[]` |
| `field.file` | A file from the phone, with `types` such as `['image/*']` and `maxSize` in bytes | `ChosenFile` or `null` |

`field.section(title)` starts a group, `field.note(text)` adds a paragraph, `field.button({ label, onPress })` adds a row that runs your code, `field.page({ title, items })` opens a page with more settings, and `field.custom(render)` draws a part of your own. Every field takes `description`, `isVisible(values)` and `isDisabled(values)`. A text can be a function, such as `label: () => t.loud`, so that it follows the language.

A file field opens Discord's own file chooser and copies the chosen file into the plugin's storage, under `files/`. Its value is `null` until the user chooses one, and then `{ uri, name, type, size }`: `uri` is the `file://` address of the copy, `name` the name that the file had on the phone, `type` its kind in lower case, such as `image/png` (empty if the phone doesn't say), and `size` its size in bytes. Pass `uri` to what reads a file by its address, such as `<Image source={{ uri: file.uri }} />`. Without `maxSize`, a file can have 25 MB. `types` and `maxSize` count when the user chooses, so a file that was saved before you lowered `maxSize` stays. The copy that a setting lets go of is deleted: when the user removes the file or chooses another one, and when the settings go back to their defaults. Clearing the plugin's data or uninstalling the plugin deletes the copies, too. This needs `"duskcord.api": { "version": ">=1.4 <2" }` in the manifest.

`api.settings` has `get`, `set`, `setAll`, `reset`, `getAll`, `onChange`, `subscribe`, and the hooks `use(key)` and `useAll()`. Every value is its default until the saved file is read: `await settings.whenLoaded()` if the first value matters. A saved value of the wrong kind, such as a text where a number belongs, counts as not saved, and a number outside of its range moves into it.

`defineSettings`, `field` and `defineMessages` work at the top of a file. A plugin that has a `SettingsComponent` too keeps its own page, and can draw the settings inside it with `<SettingsPage schema={settings} settings={api.settings} />` from `@duskcord/settings/Page`.

### Toasts, alerts, sheets and notices

`api.ui` shows things to the user. What is still open when the plugin stops closes with it.

```ts
start({ ui }) {
    ui.toast('Saved')
    ui.toast({ text: 'Could not save', kind: 'danger' })

    // A card at the top of the screen, for something the user should see without a tap
    const notice = ui.notify({
        title: 'Download finished',
        body: 'theme.json is ready',
        kind: 'success',
        buttons: [{ text: 'Open', onPress: open }],
    })
    notice.update({ body: 'Opened' })

    // Both wait for the user
    if (await ui.confirm({ title: 'Delete the list?', isDangerous: true })) {
        const name = await ui.prompt({
            title: 'Name of the new list',
            validate: value => (value.trim() ? undefined : 'Type a name'),
        })
    }

    ui.showActions({
        title: 'List',
        actions: [
            { label: 'Copy', icon: 'CopyIcon', onPress: copy },
            [{ label: 'Delete', kind: 'danger', onPress: remove }],
        ],
    })
}
```

`ui.alert` shows an alert with your own buttons, and `ui.openSheet(Component, props)` opens a component of yours as a sheet. A notice stays for five seconds, or until someone dismisses it with `duration: 0`. At most three show at once, and the others wait. Where the app can't draw the cards, a notice shows as a toast.

`@duskcord/components` has the parts that Duskcord's own pages are made of: `Screen`, `Pages` (pages inside a page, with the back button of the phone), `ErrorBoundary`, `TextField`, `NumberSlider` and `Hint`.

### Slash commands

```ts
start({ commands }) {
    commands.register({
        name: 'roll',
        description: 'Rolls a die',
        options: [
            { name: 'sides', description: 'Sides of the die', type: 'integer', minValue: 2 },
            { name: 'send', description: 'Send the result to the chat', type: 'boolean' },
        ],
        execute({ args, reply, send }) {
            const sides = Number(args.sides ?? 6)
            const text = `Rolled ${1 + Math.floor(Math.random() * sides)}`

            return args.send ? send(text) : reply(text)
        },
    })
}
```

The command shows next to Discord's own built-in commands, and goes away when the plugin stops. It runs on the phone, and no request goes to Discord's servers for it. `reply` shows a message that only the user sees, and `send` sends a message as the user, so use it only when the user asked for that.

Discord's own analytics count a command that the user picks, with its ID and the text that they typed to find it. The No Track plugin, which is on by default, keeps that from leaving the phone.

Option types are `string`, `integer`, `number`, `boolean`, `user`, `channel` and `role`. The last three give an ID. An option with `choices` lets the user pick one. `isAvailable(place)` hides a command where it gives `false`. An error in `execute`, or a promise that rejects, shows the user a message that only they see.

Duskcord's own commands are `/duskcord`, `/plugins`, `/settings`, `/updates`, `/reload`, `/console`, `/inspect`, `/modules`, `/styles`, `/link` and `/crashlog`. A name that is taken is refused.

### Menu items

```ts
start({ menus }) {
    menus.message.add({
        id: 'copy-id',
        label: 'Copy message ID',
        icon: 'CopyIcon',
        isVisible: ({ content }) => content.length > 0,
        onPress: ({ messageId }) => Clipboard.setString(messageId),
    })
}
```

| Menu | Where | What `onPress` gets |
| --- | --- | --- |
| `menus.message` | Long press on a message | `message`, `messageId`, `channel`, `channelId`, `guildId`, `authorId`, `content` |
| `menus.channel` | Long press on a channel or a thread | `channel`, `channelId`, `guildId` |
| `menus.guild` | The menu of a server | `guild`, `guildId` |
| `menus.user` | The three dots of a profile | `user`, `userId`, `channel`, `channelId`, `guildId` |

The items of all plugins show as one group at the end of the menu, sorted by `order`. `label` can be a function of the same context, and `kind: 'danger'` marks an item that deletes. The menu closes before `onPress` runs. The server menu shows no icons, as Discord's own rows there have none. `message`, `channel`, `guild` and `user` are Discord's own records, so their fields can change with a new Discord.

If Discord changes a menu so much that Duskcord no longer knows where the items go, the menu opens as Discord made it, without the items.

All of this needs `"duskcord.api": { "version": ">=1.3 <2" }` in the manifest, as older versions of Duskcord lack it.

### Styles

```ts
start({ styles }) {
    styles.add(`
        message:mentioned { border-left-color: #f0b232 }
        ChannelHeader { padding: 4 8 }
    `)

    // A key keeps sheets apart, and the same key replaces its sheet
    const remove = styles.add('Avatar { border-radius: 4 }', 'avatars')
}
```

The rules are written as on the Styles page, see [styles.md](styles.md). They go away when the plugin stops. `add` returns a function that removes the rules it added, and `styles.remove(key)` removes the rules of a key. A call with the same key replaces the sheet and leaves nothing behind, so a plugin can call it whenever its settings change. Rules added after the plugin stopped don't apply, and the plugin's `logger` says so.

The user's own rules win a tie with those of plugins, and the Styles page lists the rules of each plugin. Of the 2,000 rules that apply, the user's come first, and plugins share what is left.

Problems in the rules go to the plugin's `logger`, and the rest of the rules still work. This needs `"duskcord.api": { "version": ">=1.4 <2" }` in the manifest.

### Kinds of text

Discord 360.9 renamed the kinds of text for `variant` and `Design.TextStyleSheet`: `text-md/medium` became `body-md/medium`, `text-xxs/*` became `footnote/*`, the `experimental/` names lost their prefix, and the bold weights are gone. Duskcord gives every Discord both the old and the new names (`lib/discord/src/text-variants.ts`), each as the closest kind that Discord has, so you can use either. A kind that Discord lacks entirely is still `undefined`, so read it with `?.`: `Design.TextStyleSheet['body-md/medium']?.lineHeight ?? 20`.

### Languages

A plugin can show its texts in the language of the app. Duskcord has English and Turkish, see [Languages](languages.md).

```tsx
import { defineMessages } from '@duskcord/utils/intl'
import { useLanguage } from '@duskcord/utils/intl/react'

const t = defineMessages(
    { loud: 'Loud', sent: (count: number) => `${count} sent` },
    { tr: { loud: 'Yüksek sesle', sent: count => `${count} gönderildi` } },
)

const Settings = () => {
    // Renders again when the language changes
    useLanguage()

    return <Design.TableRow label={t.loud} subLabel={t.sent(3)} />
}
```

Read `t.loud` when you show it, not at the top of the file. A text without a translation is shown in English.

This needs `"duskcord.api": { "version": ">=1.2 <2" }` in the manifest, as older versions of Duskcord lack it.

### Imports

A plugin can import its own files, `react`, `react-native`, and the public part of `@duskcord/*`. The build refuses everything else and lists what you can import. Type imports are always allowed.

### Discord's Phoenix client

Discord's newer client, Phoenix, has no React Native. Duskcord runs plugins there on an engine of its own, see [phoenix.md](phoenix.md). A plugin starts there as usual, and its settings page shows. Keep these differences in mind:

- Almost nothing of Discord's code is there. Duskcord brings stand-ins for a few parts, with Discord's paths and names, so the code of a plugin runs on them unchanged: the chat bar, the menu of a message, the question before a message is deleted, the look of a message and the double tap on one. [phoenix.md](phoenix.md#plugins-on-phoenixs-screens) lists them. A search for any other module of Discord finds nothing, and a patch of another screen has nothing to patch.
- Messages work like in the other client. A patch on `sendMessage` or `editMessage`, found with `withProps('sendMessage', 'editMessage')`, runs on the messages that the user sends and edits, and can change the text, keep the message back or ask first. `onFluxEventDispatched` hears of `MESSAGE_CREATE`, `MESSAGE_UPDATE`, `MESSAGE_DELETE` and `MESSAGE_DELETE_BULK`, and a patch that keeps one of these back keeps it from Phoenix too. `MessageStore` has the messages of the chats that the user opened. `UserStore`, `ChannelStore`, `GuildStore`, `GuildMemberCountStore`, `SelectedChannelStore`, `DraftStore`, `PresenceStore` and `SessionsStore` answer as well. A plugin can't send a message by itself there, and can't make a request in the name of the account. `jumpToMessage`, `transitionToGuild` and `transitionTo` go to a chat or a message. [phoenix.md](phoenix.md#messages-and-plugins) has the details.
- `styles.add` reaches the views that Phoenix draws itself, for rules that pick a view by its kind and its name, such as `[accessibilityId="composer.gift"] { display: none }`. [phoenix.md](phoenix.md#styles-on-phoenixs-screens) lists what works. `globalThis.__DUSKCORD_PHOENIX__` is `true` there, for a plugin that wants to tell the clients apart.
- `fetch`, timers, the plugin's storage, toasts, alerts, sheets, modals and pages work, also over a chat. While no view of Duskcord is on screen, an alert made with `Design.AlertModal` and `Design.AlertActionButton` is an Android dialog if it only has a text without links and up to three buttons. Any other one is a sheet.
- The components of `react-native` and of Duskcord's design draw Phoenix's views. They take the usual props, and what Phoenix has no view for looks simpler. A view knows its size but not its place on the screen, and [a few other things](phoenix.md#react-natives-parts) differ.

A plugin that needs Discord's code should check what it found before it uses it, as it should in the other client.

## Install a plugin

On Android:

1. Copy the ZIP file to the phone.
2. Open **Settings** > **Plugins** in Discord, and tap the gear.
3. Tap **Install from file** and choose the ZIP file.
4. Switch the plugin on in the **Plugins** list.

On iOS, install plugins from a repository.

If Discord crashes three times in a row, Duskcord starts it once without the plugins that you switched on. You can switch the broken one off then.

If a plugin makes a page fail, Duskcord switches that plugin off, shows the page again, and tells you so in a notice with a button that switches it back on. It only does so when the error comes out of the plugin's own code or a component of the plugin itself breaks. It does so once every ten seconds, at most three times until the app starts again, and only once for each plugin. A plugin that only wraps a function of Discord that failed, or only draws a part of Discord that failed, stays on. The error page names it and has a button for it. **Settings** > **Duskcord** > **Turn off plugins that break a page** switches this off.

If the same page fails again in the code of that plugin right after, switching it off was no use. Duskcord then switches the plugin back on, tells you so, and leaves that plugin alone until the app starts again.

**Browse** on the **Plugins** page lists the plugins of your repositories. The chips under the search filter by tag, the filter button also sorts by the newest first, and the page of a plugin shows its screenshots.

On Android, a link to the ZIP file of a plugin shows as a card in chat, with a button that installs the plugin, updates it, or opens its page. Only links to files of repositories that you added and switched on become cards, and only files in the folder of the repository itself. A tap never installs by itself: the plugin manager asks first. **Settings** > **Duskcord** > **Plugin cards in chat** switches the cards off.

**A plugin can do everything that Discord can do**, including reading your messages and your account's token. Only install plugins from people you trust. Never write plugins that collect tokens or messages.

## Publish in Duskcord's repository

Every Duskcord app has our repository, `https://github.com/emirassssssssn/dusk/releases/download/plugins/index.json`. Anyone can send a plugin for it, or a theme, see [themes.md](themes.md#publish-themes). [CONTRIBUTING.md](../CONTRIBUTING.md) has the steps and the rules.

`deno run plugins:check` checks the rules that a computer can check, for plugins and themes. Add `--base origin/main` to compare with the main branch, as GitHub does for a pull request.

### Review a pull request

The **Check plugins** workflow runs for every pull request. Its summary page lists the plugins and themes, what must be fixed, and lines that need a closer look, such as internet connections, native code, and screenshots.

**A green check does not mean that a plugin is safe.** It finds mistakes and obvious problems. Someone who hides something on purpose can get past it, so read all of the code:

1. If the pull request comes from someone new, GitHub asks before it runs the workflow. Look at the changed files first. A plugin only needs files in its own folder. Be careful if it also changes `.github` or `bundle/scripts`, as it could change the check itself.
2. Read every file of the plugin. Ask about everything that you don't understand.
3. For an update, make sure that it comes from the plugin's author.
4. Download `plugins` from the workflow's summary page, and try the ZIP file on a phone. It also has the file of each theme, to add with **Add from a file**.
5. Merge. The **Plugins** workflow then publishes the plugin by itself, and shares it on Discord if that is set up. Phones get it with their next update check.

To remove a plugin, delete its folder on `main`. The workflow then publishes the list without it. **Phones that already have it keep it.** If it is harmful, also publish a higher version of it that does nothing, and warn the users.

### Set up GitHub

Do this once, in the settings of the repository:

1. Under **Actions** > **General**, choose **Require approval for all external contributors**.
2. Under **Rules** > **Rulesets**, make a rule for the branch `main` that requires a pull request and the status check **Check plugins**. The check appears in the list after it ran once. Add yourself to the bypass list if you want to push without a pull request. The **Release** workflow can't push the new version number to `main` with this rule, so raise it there before you run the workflow.
3. Run the **Plugins** workflow once. Until then, the app finds no repository at the address above.

### Share plugins on Discord

The **Plugins** workflow can write into a channel of your Discord server when a plugin is new or has a new version:

1. In Discord, open the settings of a text channel, then **Integrations** > **Webhooks** > **New Webhook**. Choose a name and a picture, and copy the address of the webhook.
2. On GitHub, open **Settings** > **Secrets and variables** > **Actions**, and add a repository secret with the name `DISCORD_PLUGINS_WEBHOOK` and the address as its value.
3. Run the **Plugins** workflow under **Actions**. The first run shares every plugin, later runs only what is new.

Everyone who has the address can write into the channel, so never put it into a file or a message. If someone got it, delete the webhook in Discord and make a new one.

Each message has a link to the ZIP file. Duskcord on Android shows that link as a card with an **Install** button, for everyone who has the repository.

The file `announced.json` in the release `plugins` remembers which versions are in the channel. Delete it there to share every plugin again.

Themes go to a channel of their own the same way, with a webhook in the secret `DISCORD_THEMES_WEBHOOK`. Their messages link to the file of the theme, which Duskcord shows as a theme card. `announced-themes.json` remembers which versions are there.

## Publish your own repository

A repository is a folder on a web server with the ZIP files and an `index.json`. Duskcord checks the size and the SHA-256 digest of each file before it installs it, and updates plugins from there. A repository can also have themes, see [themes.md](themes.md#in-your-own-repository).

Besides what `manifest.json` has, each plugin in `index.json` can have `tags`, `screenshots` as `https` addresses of pictures in the folder of the repository, and `updated`, the ISO 8601 date of its last change, for the order by newest. The loader leaves out what breaks these rules, and keeps the rest of the plugin. It doesn't read an `index.json` with objects or lists more than 64 deep at all.

Write the name of the repository into `bundle/plugins/repository.json`. Then build the plugins with the address of the folder:

```sh
deno run plugins --url https://example.com/plugins
```

This also builds the themes of `bundle/themes`, and takes the dates from git. Upload everything in `dist/plugins`, and `index.json` last. Users add `https://example.com/plugins/index.json` as **Repository URL** on the page behind the gear.

On GitHub, the **Plugins** workflow does this instead, for every change of `bundle/plugins` or `bundle/themes` on `main` or when you run it. It puts the files into a release named `plugins`. The address is then `https://github.com/<owner>/<name>/releases/download/plugins/index.json`. In a fork, first enable the workflows under **Actions**, and remove the plugins that aren't yours.

For an update, raise the `version` in `manifest.json` and publish again. Never change a version that is already published.

## Tests

| What | Where |
| --- | --- |
| Built-in plugins with modules shaped like the ones in Discord 352.6, through the real patcher and module finder | `bundle/src/plugins/tests` |
| The build, and the script that comes out of it, run by Duskcord's own loader code | `bundle/scripts/external-plugins` |
| The themes of the repository | `themes.test.ts` in the same folder |
| How the loader reads an index, with tags, screenshots, dates, and themes | `RepoIndexTest` in `core` |
| The rules for pull requests, with real commits | `check.test.ts` in the same folder |
| The messages on Discord, with an imitated Discord | `announce.test.ts` in the same folder |
| Installation from a repository with the code that runs on the phone | `BuiltPluginsTest` in `android` |

Each script is also compiled with Discord's version of Hermes during the build.

Not tested yet: the built-in message plugins, the message plugins of the store such as Text Replace, and their settings pages on a phone, the tags, the order by newest, and the screenshots of the store on a phone, and the workflows on GitHub.
