# Themes

A theme changes the colors of the whole app, and it can also bring settings and styles. Users find themes in **Settings > Duskcord > Themes**.

This page explains how to make a theme, how to share it, and how themes work inside Duskcord.

## Make a theme

A theme is JSON text. It only has colors, settings, styles, and a few texts, so a theme from somebody else can't run code, load pictures, or read anything.

```json
{
  "format": 1,
  "id": "deep-forest",
  "name": "Deep Forest",
  "description": "Dark green with a warm accent",
  "author": "Ada",
  "version": "1.0.0",
  "base": "dark",
  "palette": {
    "background": "#101c16",
    "accent": "#c9803a"
  }
}
```

1. Copy the text above and change it. In the app, **Copy** on the card of the theme that is on gives you the text of a theme.
2. Copy your text, and open **Settings > Duskcord > Themes** in Discord.
3. Tap **Add from clipboard**. A theme saved as a JSON file works too, with **Add from a file**.
4. The theme shows at once, and a card at the bottom asks if you want to keep it. See [Keep a theme](#keep-a-theme).
5. To change it, edit the text and add it again. The same `id` replaces the old version.

To share a theme, paste its text into a message. A code block around it is fine. See [Theme cards in chat](#theme-cards-in-chat).

| Field | Needed | What it is |
| --- | --- | --- |
| `format` | Yes | `1`, or `2` for a theme with `settings`, `styles`, or `tags`. |
| `id` | Yes | Lowercase letters, numbers, and single dashes, up to 40 characters. Can't be the ID of a built-in theme. |
| `name` | Yes | Up to 40 characters. |
| `base` | Yes | The theme of Discord it starts from: `light`, `ash`, `dark`, or `onyx`. |
| `description` | No | Up to 200 characters. |
| `author` | No | Up to 40 characters. |
| `version` | No | One to three numbers with dots, such as `1.0.0`, which is also the default. |
| `palette` | No | A few main colors. Duskcord makes all others from them. |
| `colors` | No | Single colors by what they are for, such as `TEXT_LINK`. |
| `raw` | No | Single colors of Discord's scales, such as `NEUTRAL_86`. |
| `settings` | No | Up to 24 choices for the user, see [Settings](#settings). Format 2 only. |
| `styles` | No | Rules of the style engine, see [Styles](#styles). Format 2 only. |
| `tags` | No | Up to 8 words for the store, such as `dark` or `retro`: lowercase letters, numbers, and dashes, up to 24 characters each. Format 2 only. |

A theme needs at least one color in `palette`, `colors`, or `raw`. In format 2, styles alone are enough. Colors look like `#1e2030`. In `colors` and `raw` they can also be see-through, such as `#1e203080`.

Duskcord 1.16.0 and older only know format 1, so use format 1 for a theme without settings, styles, and tags.

### Start with the palette

| Color | What it changes |
| --- | --- |
| `background` | The color behind most screens. All grays follow it: cards, menus, borders, and quiet text. |
| `text` | Normal text. If you leave it out, it gets a hint of the background. |
| `accent` | Replaces Discord's blurple: buttons, switches, mentions, and more. |

Texts stay about as easy to read as in Discord's own themes, as Duskcord keeps the steps in brightness between the grays. Two things are up to you:

- Choose a `background` about as bright as the one of the `base`. Use `light` for a bright one, and `dark` or `ash` for a dark one.
- If white is hard to see on the `accent`, Duskcord puts dark text on it.

Red, green, and yellow keep their color, as they mean something in Discord.

### Change single colors

`colors` wins over `raw`, and `raw` wins over `palette`.

```json
"colors": {
  "TEXT_LINK": "#ffb86b",
  "MENTION_BACKGROUND": "#ffb86b33"
}
```

The names are Discord's. These are some that are easy to see:

| Name | Where |
| --- | --- |
| `BACKGROUND_BASE_LOWEST`, `BACKGROUND_BASE_LOWER`, `BACKGROUND_BASE_LOW` | Behind everything, from back to front |
| `BACKGROUND_SURFACE_HIGH`, `CARD_BACKGROUND_DEFAULT` | Cards and groups of settings |
| `TEXT_STRONG`, `TEXT_DEFAULT`, `TEXT_SUBTLE`, `TEXT_MUTED` | Text, from strong to quiet |
| `TEXT_LINK`, `TEXT_BRAND` | Links, and text in the accent color |
| `MENTION_BACKGROUND`, `MENTION_FOREGROUND` | Mentions |
| `CHANNELS_DEFAULT` | Channel names |
| `MOBILE_CHATINPUT_BACKGROUND_DEFAULT` | The message field |
| `CONTROL_PRIMARY_BACKGROUND_DEFAULT`, `CONTROL_PRIMARY_TEXT_DEFAULT` | Main buttons |

Discord changes its names from time to time. A name it doesn't know does nothing, and the rest of the theme still works.

### Settings

A theme in format 2 can let the user choose some of its colors and styles. The settings are on the page of the theme: **Settings** on the card of the theme that is on.

```json
{
  "format": 2,
  "id": "plum-velvet",
  "name": "Plum Velvet",
  "base": "dark",
  "palette": { "background": "#1f1424", "accent": "var(--accent)" },
  "settings": [
    { "id": "accent", "type": "color", "label": "Accent", "default": "#b46cc8" },
    { "id": "glow", "type": "toggle", "label": "Glowing mentions", "default": true },
    { "id": "corners", "type": "number", "label": "Corners", "min": 0, "max": 24, "unit": "px", "default": 8 },
    {
      "id": "names",
      "type": "select",
      "label": "Names",
      "default": "accent",
      "options": [
        { "value": "accent", "label": "In the accent" },
        { "value": "roles", "label": "In the colors of roles" }
      ]
    }
  ]
}
```

| Type | Fields | What the user gets |
| --- | --- | --- |
| `color` | `default` like `#b46cc8`, without alpha | A color picker |
| `number` | `min`, `max`, `default`, and if you want `step` (`1` by default) and `unit` (`px`, `%`, or `deg`) | A slider |
| `toggle` | `default`, `true` or `false` | A switch |
| `select` | `options`, 2 to 12 of `{ "value", "label" }`, and `default`, one of the values | A list to choose from |

Every setting has an `id` (lowercase letters, numbers, and dashes), a `label` of up to 40 characters, and if you want a `description` of up to 120 characters. A number moves in steps from `min`, so its `max` and its `default` have to be a whole number of steps from `min`. The slider then reaches both.

A color in `palette`, `colors`, or `raw` can be `var(--id)` of a color setting. It then follows what the user chooses. Styles can use every kind of setting, see below.

### Styles

A theme in format 2 can bring rules of the [style engine](styles.md) in `styles`, up to 100,000 characters. The whole theme can have up to 150,000 characters as **Copy** writes it, so every theme can be copied and added again. The styles show only while the theme is on, and only while styles are on in **Settings > Duskcord > Styles**.

```css
/* Names in the accent, if the user chose so */
@if --names = accent {
    message {
        name-color: var(--accent);
    }
}

/* Mentions glow in the accent, if the setting is on */
@if --glow {
    message:mentioned {
        background: theme(CONTROL_PRIMARY_BACKGROUND_DEFAULT, 16%);
        border-left-color: var(--accent);
    }
}
```

Two things work only in the styles of a theme:

- `var(--id)` is the value of a setting: a color, a number with its unit such as `8px`, the value of a `select`, or `on` or `off` for a toggle. `var(--id, 4)` takes `4` when the theme has no such setting.
- `@if --id { ... }` uses the rules inside only while a toggle is on, and `@if not --id { ... }` only while it is off. `@if --id = value { ... }` and `@if --id != value { ... }` compare the value of any setting. They can be inside each other, four deep.

The rules of a theme win over the ones of plugins, and your own rules on the Styles page win over the ones of the theme. Under **Styles of the theme and plugins**, the Styles page says how many rules of the theme there are, and how many problems they have. What has a problem is left out, and the rest of the theme still works. `deno run plugins:check` names each problem with its line, also in `@if` blocks that are off by default, see [Publish themes](#publish-themes).

## Keep a theme

A theme that you add, a change of its settings, and an update of the theme that is on show at once. A card at the bottom of the screen asks **Keep** or **Undo**. Without an answer, what you had before comes back after 15 seconds. So a theme that makes the app hard to use can't stay by mistake. The card has its own colors, so a theme can't hide it.

While the card waits, the theme from before can't be updated or replaced, as **Undo** brings it back as it was. If Duskcord closes before an answer, it starts with what you kept, also in the chat.

Built-in themes and **Discord** are kept at once, as they always look right.

In Recovery Mode, Discord keeps its own colors. You can still choose a built-in theme or **Discord** there for the next start, but themes that you added, their settings, and the update of the theme that is on wait for a normal start.

## Find themes

**Browse themes** on the Themes page shows the themes of your [repositories](plugins.md#publish-your-own-repository), with a preview of each. Duskcord's own repository is there from the start, and its themes come from `bundle/themes`.

- Search by name, author, description, or tag. The chips under the search filter by tag. The button next to the search sorts by name, or by the newest first.
- **Use** adds the theme and turns it on. A tap on a theme opens its page, where **Install** only adds it.
- A theme with the ID of one that you added from somewhere else, such as another repository or a chat, is no update of yours, even with a higher version. Its page says so, and **Replace** puts it in the place of yours.
- Pull down to check the repositories for new themes.

Duskcord looks for new versions of the added themes, in the repository that each of them came from, 20 seconds after Discord connected. A notice says which have one, once for each version. **Updates** on the Themes page updates them one by one or all at once. Nothing updates by itself.

## Theme cards in chat

On Android, a theme in a message shows as a card under it, with **View**:

- the text of a theme in a code block, or a message that is only the text of a theme,
- a link to the file of a theme in one of your repositories that is turned on.

**View** opens the page of the theme, with its preview. Nothing changes until you tap **Use** there, and then the theme has to be kept like any other. A message has up to three cards, and the cards of plugins come first. **Settings > Duskcord > Theme cards in chat** switches the cards off.

## Publish themes

### In Duskcord's repository

Each theme has its own folder in `bundle/themes`, with the ID of the theme as its name:

| File | Content |
| --- | --- |
| `theme.json` | The theme |
| `styles.css` | The styles of the theme, if it has any, instead of `styles` in `theme.json` |
| `README.md`, `LICENSE` | If you want |

`deno run plugins:check` checks the themes too, like Duskcord does when someone adds one, and the styles like the style engine does. For a change, raise the `version`, so phones see the update. The **Plugins** workflow publishes the themes with the plugins, and can share them on Discord, see [plugins.md](plugins.md#share-plugins-on-discord).

### In your own repository

The `index.json` of a repository can have `themes`, by ID:

```json
"themes": {
  "plum-velvet": {
    "theme": { "format": 2, "id": "plum-velvet", "name": "Plum Velvet", "...": "..." },
    "url": "https://example.com/plugins/theme-plum-velvet.json",
    "updated": "2026-12-26"
  }
}
```

`theme` is the whole theme, with the same `id`. `url` is the file of the theme in the folder of the repository, for links in chat. `updated` is an ISO 8601 date, for the order by newest. `deno run plugins --url` writes all of this from `bundle/themes`. A repository can have up to 500 themes. Each entry can have up to 160,000 characters as JSON, room for a theme of 150,000 with its `url` and `updated`, and all of them together up to 5,000,000. The loader leaves out entries that break these rules, and Duskcord leaves out themes that it can't read, and says how many on the store page.

## What stays as it is

- **Some places only change after a restart.** Discord reads a few colors once, when it starts. Use **Reload app** on the Themes page.
- **Discord's own theme settings do nothing while a theme is on.** Choose **Discord** on the Themes page to use them again. Duskcord never changes them.
- **Discord's color themes (Nitro)** mix with a theme. Turn one of them off.
- **Profiles with their own colors** keep them.
- **Recovery Mode** always shows Discord's colors.
- **Discord's Phoenix client** shows the colors of a theme. Of its styles it shows the message rules and the rules that pick a view of Phoenix by its kind and its name, see [phoenix.md](phoenix.md#styles-on-phoenixs-screens). It keeps the theme of Discord that you chose in its settings, and the theme changes the colors of that one. [phoenix.md](phoenix.md#themes-on-phoenixs-screens) says what a theme doesn't reach there.

## How it works

Discord has about 450 semantic colors, such as `TEXT_LINK`. Each one points to one of about 1,700 raw colors for every theme of Discord. Nearly all grays come from one scale (`NEUTRAL_1` to `NEUTRAL_100`), and everything in blurple from another.

```
Start of the app (before any module of Discord)
  bundle/src/themes/preinit.ts   reads the chosen theme, waits for Discord's color tables,
                                 and writes the colors of the theme into them
  bundle/src/themes/discord.ts   tells Discord which of its themes is the base,
                                 and makes it create its styles again after a change
Start
  bundle/src/themes/start.ts     gives the styles of the theme to the style engine,
                                 and sends the colors to the loader 5 seconds later
  bundle/src/themes/ui/start.ts  the card that keeps a theme, and the notice of updates
```

**The colors go into Discord's own tables** (`engine.ts`). No function that Discord uses for colors is replaced, so its contrast and saturation settings still work. Turning a theme off puts the old values back.

**The palette moves whole scales** (`palette.ts`). It works in [OKLab](https://bottosson.github.io/posts/oklab/), where the same step in brightness looks the same for every color. Grays are placed between black, the background, the text, and white. Blurple tones keep their distance in brightness and strength to the accent.

**Settings become colors before anything else reads them** (`settings.ts`). Duskcord puts the chosen values into a copy of the theme, and the rest of the code only sees plain colors. The styles get the values as variables of the style engine. While a slider moves, the styles follow 150 ms after it rests.

**A change shows up without a restart** because Discord keeps its styles per theme context. Duskcord adds an experiment that nobody has (`duskcord-<number>`) to the context. Discord doesn't know that context yet, so it makes its styles again.

**The chat is not JavaScript.** It takes its colors from the resources of the Android app. The bundle sends the new colors to the loader (`duskcord.themes.setColors`), and `ThemeSupport.kt` answers when Android is asked for one of them. It hooks only methods of Android, and only once a theme is on. The loader keeps the colors of the kept theme in `files/duskcord/theme-colors.txt`, as it needs them before the bundle runs. Colors that still wait for **Keep** only show.

**Discord's Phoenix client draws without JavaScript.** Its colors are part of its core. So the bundle tells the loader what the theme makes of each of Discord's colors (`phoenix.ts`, with `duskcord.themes.setPhoenixColors`), and the loader replaces the colors on their way to the screen. The loader keeps them in `files/duskcord/phoenix-colors.txt`. See [phoenix.md](phoenix.md#themes-on-phoenixs-screens).

**Themes of repositories come from the loader.** It reads `themes` from each `index.json` with the plugins, and keeps only what fits the rules above (`RepoIndex.kt`). The bundle asks for them with `duskcord.plugins.repos.listThemes`, and checks each with `parse.ts`, like a theme from the clipboard.

The chosen theme, the added ones, where each came from, and their settings are in `files/duskcord/themes.json`. The versions that a notice already named are in `files/duskcord/theme-updates.json`.

| File | Content |
| --- | --- |
| `bundle/src/themes/parse.ts` | Checks a theme. Everything from a user goes through it, also what was saved. |
| `bundle/src/themes/settings.ts` | The values of settings, and the theme with them. |
| `bundle/src/themes/palette.ts` | Makes all colors from a palette. |
| `bundle/src/themes/engine.ts` | Writes colors into Discord's tables, and restores them. |
| `bundle/src/themes/phoenix.ts` | What a theme makes of Discord's colors, for Discord's Phoenix client. |
| `bundle/src/themes/store.ts` | The chosen theme, the added ones, keeping, and saving. |
| `bundle/src/themes/styles.ts` | The styles of the theme in the style engine. |
| `bundle/src/themes/catalog.ts` | The themes of the repositories, and their updates. |
| `bundle/src/themes/cards.ts` | Themes in messages, for their cards. |
| `bundle/src/themes/builtin.ts` | The built-in themes. |
| `bundle/src/themes/ui` | The card that keeps a theme, the page of a theme, the preview, and the notice of updates. |
| `bundle/src/plugins/start/settings/screens/DuskcordThemesSettingScreen.tsx` | The Themes page. Next to it: the store and the settings of a theme. |
| `bundle/scripts/external-plugins/themes.ts` | The themes of Duskcord's repository. |
| `core/src/commonMain/kotlin/app/duskcord/plugins/repos/RepoIndex.kt` | Reads the themes of a repository. |
| `android/src/main/kotlin/app/duskcord/xposed/tweaks/ThemeSupport.kt` | The colors of the chat on Android. |
| `android/src/main/kotlin/app/duskcord/xposed/phoenix/theme` | The colors of a theme on the screens of Discord's Phoenix client. |

### Tests

`deno run test src/themes` in `bundle` runs the themes against modules shaped like the ones in Discord 352.6, with a part of its real color tables (`tests/discord-colors.json`). They also check that every built-in theme is easy to read, and test settings, keeping, styles, the store's list, updates, and the cards. `ThemeColorsTest` in `android` checks how the loader reads and keeps the colors, and `RepoIndexTest` in `core` how it reads the themes of a repository.

To check on a phone:

1. Choose a theme. The page, the tab bar, and the server list have to change right away.
2. Open a chat. Background, names, texts, mentions, and code blocks have to fit the theme.
3. Restart Discord. It has to start in the theme, without showing the old colors first.
4. Choose a theme with another base, such as Paper. The status bar icons have to stay visible.
5. Add a theme from the clipboard, and wait without an answer. The theme from before has to come back after 15 seconds.
6. Choose another theme, and close Duskcord from the recent apps before you answer. It has to start with the theme from before, also in the chat.
7. Open **Browse themes**, use a theme with settings, and change them. The preview on the Themes page, the app, and its styles have to follow.
8. Send a theme in a code block. The card has to show, and **View** has to open the theme without turning it on.
9. Send a theme with the ID of one from **Browse themes** that you added, and a higher version. Its page has to say that it is another theme, with **Replace** instead of **Update**.
10. Choose **Discord**, and restart. Everything has to look like before.
