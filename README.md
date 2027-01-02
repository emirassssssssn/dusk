<p align="center">
    <img width="100%" src="assets/banner.png" alt="Duskcord">
</p>

<p align="center">
    <a href="https://github.com/emirassssssssn/dusk/releases/latest"><img src="https://img.shields.io/badge/Download-C9BFE6?style=for-the-badge&logo=android&logoColor=2B283A" alt="Download"></a>
    <a href="https://discord.gg/D6HCcNKWEB"><img src="https://img.shields.io/badge/Support_server-F3C3AC?style=for-the-badge&logo=discord&logoColor=2B283A" alt="Support server"></a>
    <a href="#license-and-credits"><img src="https://img.shields.io/badge/GPL--3.0-83759A?style=for-the-badge" alt="License: GPL-3.0"></a>
</p>

# Duskcord

Duskcord is a mod for the Discord app on Android. It brings plugins, themes, a network engine for blocked networks, and pages of its own into Discord. A launcher app installs it as a second app, so the Discord that you already have stays as it is.

Duskcord is a modified version of [Valenced](https://github.com/Valenced/valenced). Neither Valenced nor Discord makes or supports it. [License and credits](#license-and-credits) has the details.

## Install

You need a phone with Android 9 or newer. Root is not needed.

1. Download [duskcord-launcher.apk](https://github.com/emirassssssssn/dusk/releases/latest/download/duskcord-launcher.apk) from the latest release, and install it.
2. Open the launcher and press **Install Duskcord**. It downloads the original Discord, checks its signature, adds Duskcord to it on your phone, and passes the result to Android.
3. Confirm Android's question, open Duskcord, and sign in.

The launcher shows when a new version is out, and installs it in the same way. Turn on **Test builds** in its settings to get new versions before they are stable. [docs/launcher.md](docs/launcher.md) describes every step, and what the limits are.

## What it adds to Discord

| Part | What it does |
| --- | --- |
| Plugins | Silent Typing, No Reply Mention and Clean Links come with the app. The Plugins page finds more in plugin repositories, installs them, and keeps them up to date. |
| Themes | Nine themes change the colors of the whole app. A store shows the themes of your repositories with a preview, and tells you about their updates. Themes can have settings, such as their accent, and styles. A theme in a message shows as a card. A new theme goes back by itself unless you keep it. A theme of your own is one JSON file. |
| Styles | Rules like CSS change how parts of the app look: space, corners, size, colors, or hiding a part. Pick a part with the element inspector and write its rule in a box on the page, where changes show at once. Message rules color your own messages, mentions, bots or one person. New styles go back by themselves unless you keep them. |
| Network engine | Lets Discord connect on networks that block it, without a VPN app. It works on Discord's own connections only, and certificate checks stay on. |
| Languages | Duskcord's own texts are in English and Turkish. They follow the language of Discord. |
| Slash commands | `/duskcord`, `/plugins`, `/settings`, `/updates`, `/reload`, `/console`, `/inspect`, `/modules`, `/styles`, `/link` and `/crashlog` run on the phone. Plugins can add commands, menu items, notices, settings pages and styles. |
| Updates | A page shows the installed version and the newest one with its changes, opens the launcher, and counts the plugins that have an update. |
| Plugin cards | A link to a plugin from one of your repositories becomes a card in chat, with a button that installs it. |
| Recovery | If a plugin breaks a page, Duskcord says in plain words what happened, turns that plugin off, and shows the page again. A page with crash reports helps to find the cause. |
| Leave voice on close | Leaves the voice channel when you swipe the app away. It is off until you turn it on. |
| Console | Shows what the app and its plugins log, with levels and a search. With a switch on, it also writes the logs to files on the phone, which you can save to Downloads. Tokens, passwords and e-mail addresses are hidden. |
| Element inspector | Tap a part of the screen to see the name of its component, its style, its props and where it is, and copy the details as text. The panel can hide to a few buttons, so you can pick parts on any screen. |
| Module browser | Search the modules of the app by path, by a name in their exports or by ID, see what each one exports and what uses it, and copy code that finds a module from a plugin. It loads nothing and calls no function. |
| Computer link | Link the phone to `deno run link` on a computer in the same network: the console lines show there, and code typed there runs in Discord on the phone. React DevTools on the computer shows the screens of the app, and a plugin in a folder on the computer runs on the phone again each time you save it. It asks before it links, shows a bar while linked, and seals every message with a key made from a one-time code. Android only. |
| No Track | Blocks Discord's analytics and Sentry reports. Duskcord has no analytics of its own. |
| Staff Settings | Opens Discord's staff settings, where you can try features before they are rolled out. |

Everything in this table is for Android. In Discord's newer Phoenix client, Duskcord starts the network engine, the crash log and the update check. It also brings a JavaScript engine of its own there, which runs the same bundle and plugins and draws Duskcord's settings section with the same pages as in the other client. Phoenix draws its own screens without JavaScript, so Duskcord brings stand-ins for the parts that plugins change most: the chat bar, the menu and the look of a message, and the double tap on one. What a plugin changes on other screens doesn't show there. Plugins that work on messages work there too: they change a message before it leaves, keep it back or ask first, and hear of new and deleted messages. The colors of a theme show on Phoenix's screens too, and style sheets, also those of plugins, can hide and restyle the views of Phoenix that they pick by kind and name, and the messages. Commands and badges show in the React Native client only. [docs/phoenix.md](docs/phoenix.md) has the details.

The folder [ios](ios) has a loader for iOS that is on hold. Nobody has built all of it or run it on an iPhone, and there is no release for iOS.

## Good to know

- Mods like this one are against Discord's Terms of Service. You use Duskcord at your own risk.
- Plugins are code from other people. The ones in this repository pass a review, and [CONTRIBUTING.md](CONTRIBUTING.md) lists what a plugin must never do. For a plugin from elsewhere, you trust its author.
- Google Play can't update the modded app, and Play Protect may warn about it, because its signature is new to Google.

## Documents

| Document | What it covers |
| --- | --- |
| [docs/plugins.md](docs/plugins.md) | How to write, build, install and publish a plugin |
| [docs/themes.md](docs/themes.md) | How to make a theme, with settings and styles, and how to share it |
| [docs/styles.md](docs/styles.md) | How to write style rules, what they can change, and how the style engine works |
| [docs/network-engine.md](docs/network-engine.md) | How the engine works, what it never does, and how to test it |
| [docs/launcher.md](docs/launcher.md) | How the installation and the updates work |
| [docs/languages.md](docs/languages.md) | How texts are translated, and how to add a language |
| [docs/developer-tools.md](docs/developer-tools.md) | The console, the log files, the element inspector, the module browser, the computer link with React DevTools and plugins from the computer, and what they hide |
| [docs/phoenix.md](docs/phoenix.md) | What Duskcord does in Discord's Phoenix client, how it notices Phoenix, its JavaScript engine there, its section in Phoenix's settings, its themes and styles on Phoenix's screens, and how plugins change those screens and take part in the messages there |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to send a plugin to the shared repository |

## What is where

| Folder | Content |
| --- | --- |
| [bundle](bundle) | The TypeScript code that runs inside Discord: the plugin system, the pages, the themes, and the built-in plugins. [bundle/plugins](bundle/plugins) and [bundle/themes](bundle/themes) have the plugins and themes of the shared repository. |
| [core](core) | Kotlin code that the loaders share, such as the plugin files and their checks |
| [android](android) | The loader for Android. It starts the bundle inside Discord, and has the network engine. |
| [android/patches](android/patches) | The patches that put the loader into Discord's APK |
| [launcher](launcher) | The app that downloads Discord, mods it on the phone, installs it, and looks for updates |
| [ios](ios) | The loader for iOS, on hold |

## Build it yourself

You need JDK 25, the Android SDK, and [Deno](https://deno.com) in the version that [bundle/.dvmrc](bundle/.dvmrc) names.

```sh
# The bundle alone, with its tests
cd bundle
deno install
deno run build
deno run test
cd ..

# The loader for Android, with the bundle in it
./gradlew :android:assembleDebug

# The launcher, with the loader and the patches in it
./gradlew :launcher:assembleRelease -Pduskcord.repository=emirassssssssn/dusk
```

`duskcord.repository` names the GitHub repository whose releases the launcher follows. For a fork, give your own. The addresses that the app shows, such as the source and the plugin repository, are in [bundle/build.env](bundle/build.env). [docs/launcher.md](docs/launcher.md#build) explains the signing keys.

## Help

The [support server](https://discord.gg/D6HCcNKWEB) has downloads, help and news. [@emirassn](https://discord.com/users/1237835085206650953) owns and maintains Duskcord.

## License and credits

Duskcord is free software under the [GNU General Public License, version 3](LICENSE). The source of every release is in this repository.

Duskcord is a modified version of [Valenced](https://github.com/Valenced/valenced), which has the same license. The changes began in December 2026. Since then, this project has added the launcher, the network engine, the plugin repository, its own theme system, the languages and most of the pages in the table above, and it has replaced the name, the logo and the addresses. Valenced's authors took no part in these changes. Don't ask them for help with Duskcord.

Some parts have a license of their own:

| Part | License | Note |
| --- | --- | --- |
| [android/patches](android/patches) | [AGPL-3.0-or-later](android/patches/LICENSE) | Copyright (C) 2026 Cossale and Reseam contributors. Its [NOTICE](android/patches/NOTICE) has more terms, and stays with every copy. |
| [bundle/lib/patcher](bundle/lib/patcher) | [CC0 1.0](bundle/lib/patcher/LICENSE) | Made by [ryan-0324](https://github.com/ryan-0324) |
| [LSPatch](https://github.com/JingMatrix/LSPatch), which the launcher uses | GPL-3.0 | The build downloads it |
| The [Reseam](https://reseam.app) engine in the launcher | AGPL-3.0-or-later | Copyright (C) 2026 Cossale and Reseam contributors |
| Montserrat, the typeface of the launcher's titles | SIL Open Font License 1.1 | The launcher shows the license |
| Code ported from [Sunbird](https://github.com/sunbird-tools/sunbird) in [the loader's phoenix folder](android/src/main/kotlin/app/duskcord/xposed/phoenix) | EUPL-1.2, which lets Duskcord distribute it under the GPL-3.0 | Copyright (C) 2026 Sunbird contributors. The ported files say so at the top. |

Discord is a trademark of Discord Inc. This project has no connection to Discord Inc.
