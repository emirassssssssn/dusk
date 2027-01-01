# Discord's Phoenix client

Discord's Android app holds two clients. The usual one is built with React Native. The newer one, Phoenix, has a core in compiled Rust and draws Android views itself. Some accounts can switch between the two in Discord's settings, and Phoenix's settings have a "Switch Back" button.

This document says what Duskcord does when Phoenix runs, how it notices that, how it runs its plugins there, how its section in Phoenix's settings works, how its themes show on Phoenix's screens, and how plugins take part in the messages there. It is for people who maintain the Android loader.

## What Duskcord does in Phoenix

Duskcord's bundle and its plugins are JavaScript, and in the other client React Native runs them. Phoenix has no React Native and no JavaScript engine. So Duskcord brings an engine of its own to Phoenix and runs the same bundle and the same plugins on it, see [The JavaScript engine](#the-javascript-engine). The bundle draws Duskcord's section in Phoenix's settings and its pages, with the code that draws them in the other client. See [Duskcord in Phoenix's settings](#duskcord-in-phoenixs-settings).

What a script can do in Phoenix has limits, as Phoenix's own screens are not JavaScript:

- A plugin starts and stops, keeps its settings and shows its settings page. It can send requests with `fetch`, read and write its files, and show toasts, sheets and alerts.
- A plugin can change how the views of Phoenix's own screens look, with a style sheet: hide a view, or change its colors, its size, its space or its text look. See [Styles on Phoenix's screens](#styles-on-phoenixs-screens). It can't put views of its own there, change what a view shows, or follow what happens on those screens. Phoenix draws them from its core, and none of Discord's JavaScript modules exist there. A plugin that looks for one finds nothing, so a plugin that only patches Discord's screens runs without doing anything.
- A plugin can change a message that you send or edit before it leaves, keep it back, or ask you first. It hears of new, edited and deleted messages, and knows who you are and which servers and channels there are. See [Messages and plugins](#messages-and-plugins). The other stores of Discord are empty and no other event comes, as Phoenix keeps its data in its core. Discord's module for requests to its own API doesn't exist, and nothing gives a script the token of the account.
- Slash commands, badges, message rules and the inspector work on Discord's JavaScript screens, so they do nothing in Phoenix. Their pages open and say so where the other client's pages do.
- A sheet or the setup guide needs a view of Duskcord to show on: its section in the settings or one of its pages. So the setup guide opens from its row and not by itself. An alert shows everywhere, as an Android dialog while no view of Duskcord is on screen.

These parts don't need the engine. They run in Phoenix as in the other client:

- The [network engine](network-engine.md). It starts before Phoenix connects. Its log says "Discord's Phoenix client started" when Phoenix starts in a run.
- The crash log. It records Java errors and the reasons the app closed. Its page is in both clients.
- The update check. While "Look for updates by itself" is on, Duskcord asks for its newest release when Phoenix starts, at most once a day. The Updates row then says when a new version is out.
- The crash counter of recovery mode. A start of Phoenix that lasts 8 seconds counts as one without a crash, so starts of Phoenix can't send the other client into recovery mode. Phoenix itself never shows the recovery dialog.

The colors of a theme show in Phoenix too, on the screens that Phoenix draws itself and on Duskcord's own. Phoenix sets its colors in its core, so the loader changes them on their way to the screen. See [Themes on Phoenix's screens](#themes-on-phoenixs-screens).

## How Duskcord notices Phoenix

Phoenix runs in the app's usual process, with the app's own application. So Duskcord's parts get their context there as in the other client, from the hook of `attachBaseContext`. Discord 360.9 and 361.7 were checked for this:

- Discord's launcher activity, `com.discord.main.MainActivity`, decides which client starts. For Phoenix, it starts Phoenix's host and then Phoenix's main activity, `com.discord.nativeapp.MainActivity`.
- If React Native already started in the process, Discord restarts the app for Phoenix, or leaves the process to React Native. So the two clients never run in one process.
- A start for a notification starts Phoenix's host too, without any activity.
- Discord's component factory, `com.discord.phoenix_launch.FatClientComponentFactory`, creates a plain `android.app.Application` only in the app's `:heapdump` process. Duskcord runs only in the app's main process.

Duskcord takes each of these as a sign that Phoenix runs (`PhoenixSupport.kt` and `PhoenixStartup.kt` of the loader):

1. Discord calls `start(Application, boolean)` of Phoenix's host, `com.discord.nativeapp.FatClient`. Discord calls it by its name, so the name stays the same in every build. This sign comes first, while the launcher activity is created.
2. Phoenix's main activity or its share activity is created. Duskcord gives the main activity to its parts that need an activity.
3. Phoenix makes the bridge to its core, `com.discord.nativeapp.leyline.bridge.GuestHost`.

With the first sign, Duskcord opens Phoenix's log file, tells the network engine, prepares its section in Phoenix's settings and starts its JavaScript engine. In the other client, none of these signs show, and nothing changes.

Parts that start with the context start before Phoenix does. So the parts that have to stay out of Phoenix check again later. The hooks of the theme colors check each time.

## Connections of Phoenix

Discord 360.9 was checked for this:

- Phoenix's core makes no TCP connections itself. Its library imports no `connect`. Its connections go out through Java.
- The gateway runs over the WebSocket of OkHttp 4.12, on `java.net.Socket`.
- Requests go through the same OkHttp, which hands them to Cronet when Google Play services has it. That Cronet is Chromium's network stack, as in the other client.

The engine reaches both the way [network-engine.md](network-engine.md) describes: the proxy settings in the app's process, which OkHttp and Chromium read, and the socket hooks.

## The JavaScript engine

The engine is QuickJS, through the library [quickjs-kt](https://github.com/dokar3/quickjs-kt). It is part of the loader, which carries the engine's native library (`JsEngine.kt` and the other files of the loader's `phoenix/js` folder). The loader's `assets/phoenix` folder holds two scripts:

- `duskcord.js` is Duskcord's bundle as plain JavaScript. It is the same code as `duskcord.bundle`, which Hermes runs in the other client.
- `phoenix.js` is the layer that the bundle runs on. The folder `bundle/phoenix` holds its source.

The layer stands in for what the bundle expects around it:

- Metro's modules. The bundle finds what it needs from Discord by searching Discord's modules. The layer defines modules of its own with the names, exports and dependencies that these searches look for, so the bundle starts as it does in the other client.
- React Native. `View`, `Text`, `ScrollView`, `Pressable`, `TextInput`, `Animated` and the other components draw views of Phoenix. The layer has a React renderer for them. `StyleSheet`, `Platform`, `Linking`, `AppState` and the other APIs are there too, and ask the app for what only the phone knows.
- Discord's design system, its settings lists, its navigation, its sheets, alerts, toasts and modals. They have the names of Discord's parts and the look of Phoenix's own settings.
- Timers, `fetch`, `console`, `URL`, `AbortController`, text encoding and the date and number formats of `Intl`, which QuickJS lacks.

The layer is not Discord. It has no chat and no module for Discord's API. Of Discord's stores and events it has the few that the loader can feed, see [Messages and plugins](#messages-and-plugins).

When Phoenix starts, the app makes the engine on a thread of its own, loads the layer, then the bundle, and starts the bundle. From then on the engine only works when the app wakes it, such as for a timer that is due, for the answer to a call, or for something the user did with a view of Duskcord. The engine has limits, so a script that goes wrong can't take Phoenix with it:

- 384 MB of memory and 4 MB of stack.
- A script that loads may run for 90 seconds, and a turn after that for 20 seconds. A script that takes longer is stopped. The engine then stops for good in this run, as nobody knows what the script left behind.
- A script that fails doesn't stop the engine. Its error goes to the log.

Scripts reach the app through Duskcord's bridge methods, the same ones as in the other client: the plugin states, the files, the network engine, the crash log, the updates and the others. So both clients keep one set of plugins and settings, in the same files of `files/duskcord`. What React Native's own modules do in the other client, the methods under `duskcord.phoenix.` do here (`PhoenixMethods.kt`): toasts, the clipboard, links, sharing, vibration, the size of the screen, and dates and numbers in the phone's language. Two of them are how the scripts take part in your messages, see [Messages and plugins](#messages-and-plugins). None of them reads the sign-in of the account.

A request of a script goes through a client of Duskcord's own (`JsFetch.kt`), not through Discord's:

- It carries only what the script gave it. It has no cookies and nothing of the account.
- It takes `http` and `https` addresses only, and `http` only where Android lets the app send without encryption.
- Certificates are checked as usual.
- It follows up to 20 redirects. A redirect to another server goes without the `Authorization` and `Cookie` headers of the script.
- An answer may have 24 MB. A request may take 2 minutes.
- It takes the proxy that the app's own connections take. So with the [network engine](network-engine.md) on, an `https` request of a script goes through the engine like Discord's connections, still encrypted from end to end.
- An error tells the script the server at most, never the rest of the address or what was sent.

If Phoenix closes by a crash while the scripts start, or while Phoenix shows views that scripts drew, the engine stays off from the next start on (`EngineGuard.kt`). Duskcord says so once. Its section then shows the pages that the loader draws itself, see [Without the engine](#without-the-engine), with a row that turns the engine on again. The next version of Duskcord also turns it on again. The same pages show when the engine stops for good in a run.

The loader's tests run the built bundle on the engine, against a stand-in for Phoenix that knows the prop names of Discord 361.7 (`EnginePagesTest.kt` and the other tests of the loader's `phoenix/js` folder). They open the section, the pages and the settings page of every plugin of the repository that has one. Gradle gives them the development bundle. With `-Pduskcord.testBundle=release` they get the bundle of the release build, as the build workflow does in a step of its own. No test runs on a phone.

## Duskcord in Phoenix's settings

Duskcord adds a section named Duskcord at the top of Phoenix's settings, below their search field if they have one. Its rows are the rows of Duskcord's section in the other client: Duskcord, Plugins, Themes, Styles, Network and Language. They look like Phoenix's own rows and pages. They follow the theme of Discord that Phoenix shows, and have the colors of Duskcord's theme.

The bundle draws the section and every page behind it, so they are the pages of the other client: the plugins with their switches, filters and settings pages, the plugin and theme stores, the updates, the network engine, the crash log, the log files, the console, the setup guide and the others. A page that a plugin registers for its settings opens the same way. Some parts look different, as Phoenix has other views than React Native:

- A sheet and an alert are both Phoenix's sheet, which comes up from the bottom. While no view of Duskcord is on screen, as in a chat, an alert is an Android dialog with the title, the text and up to three buttons of the alert. An alert that isn't made of Discord's alert parts waits for a view of Duskcord.
- A modal, such as the setup guide, is one more page, with Phoenix's arrow back.
- A row that spreads its parts apart and wraps, such as the themes of the setup guide, has no space between the parts of one row.
- Phoenix has no React Native and no Hermes. The row about React Native names Duskcord's own layer, and the row about Hermes names QuickJS, the engine that Duskcord brings.
- A background that runs from one color into another goes from left to right or from top to bottom, as Phoenix knows no other direction. Of several runs on top of each other, the first color of the first and the last color of the last remain.

Phoenix has views of its own for some parts, and the pages use them: a slider is Phoenix's slider, and a row whose parts don't fit goes on in a next row. A width in percent is a share of the view around it, and a part that is off takes no touches.

### Without the engine

While the engine is off, the loader draws the section and its pages itself (`Pages.kt` and the other files of the loader's `phoenix/settings` folder). These pages have the groups, rows, texts and icons of the other client, in English and Turkish.

Both clients keep Duskcord's settings in the same files of `files/duskcord`, in the formats of the bundle. So a change in one client shows in the other. These pages work as in the other client:

- **Duskcord** has the card, the versions, the links, the license and the switches of Duskcord's features. Its actions reload the app and enter recovery mode.
- **Updates** checks for Duskcord's newest release, shows what changed in it and opens the Duskcord launcher. It asks the repository that the build names, as the other client does. It also lists the changes of this version, and an earlier version opens a window with what changed in it.
- **Network** shows the network engine with its checks, methods and log. It turns the engine and secure DNS on and off, checks the network again and copies the diagnostics.
- **Language** picks the language of Duskcord's texts: automatic, English or Türkçe.
- **Crash log** lists why the app closed, with the plugin that likely caused a JavaScript error. It copies the report in English and clears the log.
- **Log files** lists the log files of both clients, and copies, saves and deletes them.
- **Console** shows Duskcord's lines about Phoenix, see [Phoenix's log file and console](#phoenixs-log-file-and-console).
- **Developer mode** turns the plugin with Duskcord's internal APIs on and off.

The crash log, the log files and the network page write dates in the phone's language, as the other client does. A copy of the crash log is in English, with the dates of the phone.

Plugins, themes and styles need a JavaScript engine to run and show. So without it, their pages change what the other client uses, as the other client allows in recovery mode:

- **Plugins** lists the installed plugins, with the filters and the order of the other client. A plugin turns on and off with the plugins that it needs or that need it, after the same dialogs. Its options clear its data, uninstall it, pause its updates and list its dependencies. The changes go to the plugin states that the next start of the other client uses, and the page says how many wait.
- **Themes** chooses a theme of Duskcord or Discord's own colors. It copies the theme in use, also a theme of Duskcord, and removes a theme that the user added. The settings of a theme need the other client. Only the scripts can make the colors of a theme. So Phoenix's screens show a theme that was chosen here after the other client started once with it, and Discord's own colors until then.
- **Styles** shows the rules, or an example while there are none. It turns the styles off, copies the rules and clears them. In recovery mode it says that styles are off. It doesn't count the rules or show their problems, as that needs the style engine of the other client.

Rows that need the engine stay in their places, turned off, with a line that says so. Among them are the stores of plugins and themes, the setup guide, the inspector, the modules and the computer link.

The license, the changelog, and Duskcord's icon and logo come with the loader, in its `assets/phoenix` folder.

## How the settings section works

Phoenix's core and its Java side talk through `GuestHost`. Discord 360.9 and 361.7 were checked for this:

- The core sends its screens to `applyOps(byte[], int)` as batches of UI ops. The int is the length of the batch. An op creates a view, changes its props, sets its children or deletes views. The Java side reads the batch on the core's thread, `wasm-guest`, and draws it on the main thread.
- Most batches come through `invoke(byte[])`, with 4 zero bytes in front of them. `invoke` drops those bytes and passes the batch to `applyOps`, so a hook of `applyOps` sees every batch.
- Presses and other view events go the other way, through a static method of `GuestHost` that queues them for the core. Given no bytes, the method only runs its callback.
- A prop's key is its place in Phoenix's table of prop names. The table is a static array in a class with an obfuscated name. Discord only adds names at the end of it.

Duskcord hooks both methods (`PhoenixBridge.kt` and the `phoenix` folder of the loader):

1. When Phoenix starts, Duskcord finds the prop table with DexKit, away from the main thread. The table has to hold every name that the pages need, or the section stays out.
2. Duskcord reads the batches that draw the settings. The settings list is 3 views above the row with the accessibility id `settings.row.logout`. Until the settings show, a batch with neither that id nor a navigator passes unread.
3. Duskcord adds its section to the children of the list. Its views have ids from `0x50000000` up, far above the core's. Phoenix's own ops keep their bytes.
4. No event on Duskcord's views reaches the core, which doesn't know them. Duskcord answers a press with a batch of its own. It sends the batch through the original `applyOps` on the core's thread, so it comes in order with the core's batches.
5. A page goes onto the navigator of the settings, above the core's pages. The navigator's back gesture and the page's back button close it.
6. When the core deletes the list or the navigator, Duskcord deletes its own views with them, as the Java side deletes only the views it is told about.
7. Duskcord tells Phoenix's theme from the colors of its texts, and draws its views again when the theme changes.
8. While its views show, Duskcord draws its section and the open pages again once a second where what they show changed, such as the state of the network engine. Work that takes longer, like reading the plugins or checking for updates, runs on a thread of its own, and the pages show its result this way. A page of something that is gone, like a log file that the user deleted, closes with the pages above it.

The views that scripts draw go the same way (`JsViews.kt`, `JsProps.kt` and `SettingsScreen.kt`):

- A script names the kind of a view and its props. The loader turns the names into Phoenix's keys and gives each value the type that Phoenix's core sends for that prop. A prop that this Phoenix lacks is left out.
- A script counts its views itself. Phoenix never sees these numbers. The loader gives a view an id from `0x60000000` up each time it hands it to Phoenix.
- The loader keeps what the scripts drew. So the section comes back whenever Phoenix's settings open, and a page of a script goes onto the navigator like a page of the loader.
- Only an event on a view that a script drew goes to the scripts, and only if the view listens for it. Nothing of Phoenix's own screens goes to them: no event, no view and no text.
- When the user goes back from a page, the scripts are asked first. An open sheet closes and the page stays. Otherwise the page closes.
- A picture that a script carries inside its address goes on in the one form that Phoenix reads, with its content as base64 after the comma. Phoenix doesn't read the address of a file. A picture of more than about 3 MB is left out.

A batch that Duskcord can't read passes as it came. After 3 failures, Duskcord leaves Phoenix's settings alone until the next start. The log names views only by their kinds, ids and accessibility ids, and never holds the texts of a batch.

Phoenix's Switch Back button is in its settings. So if Phoenix closes by a crash or stops responding while Duskcord's views are in its settings, Duskcord keeps them out until its next version (`PagesGuard.kt`). It says so once when Phoenix starts. Phoenix's settings then work as without Duskcord. Android tells how the app closed from Android 11 on. On older versions, Duskcord only knows of Java crashes, from its crash log.

## Themes on Phoenix's screens

Phoenix's core takes its colors from tables inside its own code. It has one set of colors for each of Discord's four themes: Light, Ash, Dark and Onyx. Duskcord doesn't change these tables. But every color comes past Duskcord on its way to the screen, as a number in a UI batch. So the loader replaces each color that the theme changes, by its value (`PhoenixPainter.kt` and the other files of the loader's `phoenix/theme` folder).

The bundle says what a theme makes of Discord's colors (`bundle/src/themes/phoenix.ts`):

- In the other client, a theme makes Discord show the theme of Discord that it starts from. Phoenix shows the theme that the user chose in Discord's settings, and Duskcord can't change that choice. So each color of all four themes of Discord becomes what the theme makes of the same color in its own. The look is the one of the theme, whichever theme of Discord shows in Phoenix.
- A color is known by its value alone. Two colors of Discord with the same value can become different colors in a theme. Then the use of the color decides: text, icon, border or background. Where the use doesn't decide either, the color that most of them become wins.
- A see-through tone of a color that the theme changes follows it, and keeps how much shows through it.
- The bundle sends the colors with `duskcord.themes.setPhoenixColors`, in both clients. The loader keeps them in `files/duskcord/phoenix-colors.txt`. So Phoenix starts in the theme, also before the scripts ran and while the engine is off.

The loader does the rest:

- It reads every batch on its way to Phoenix's Java side, the core's and Duskcord's own. A color that changes keeps its kind of number and its place. So a batch keeps its length, and nothing else in it changes.
- It knows 34 props of Phoenix that hold colors: plain colors, gradients, shadows, blurs and the pieces of a text. The prop tells the use of a color.
- It tells which of Discord's themes Phoenix shows, from colors that only one of them has. It tells the scripts, which draw Duskcord's own views for that theme.
- A view keeps its colors until the core sends new ones. So the loader keeps the colors of the views on screen as they came, up to 12 MB of them. When Duskcord's theme or Discord's theme changes, it sends these colors again in the new ones, and the screens change without a restart. With more views than fit, it lets the kept colors go and starts again. Then a change can miss the views from before, until the core sends their colors again.
- The views that scripts draw already have the colors of the theme. The layer has color tables with Phoenix's names and values, and the bundle changes them as it changes Discord's tables in the other client. The loader leaves these views as they are.
- The pages that the loader draws itself use the colors of Discord's Dark or Light theme, and get the theme like Phoenix's own views.
- A batch that the loader can't read stops this until the next start. The views that it knows get Discord's colors back first.
- If Phoenix closes by a crash while a theme is new on its screens, themes stay off Phoenix's screens until the next version of Duskcord (`PaintGuard.kt`). Duskcord says so once. A theme is new until it showed for 30 seconds and over 40 batches without a crash, once for each version.
- Recovery mode shows Discord's own colors.

A theme doesn't reach these parts of Phoenix:

- The window behind the screens and the icons of the status bar. They follow Discord's own theme. So a dark theme of Duskcord fits best while Discord shows one of its dark themes, and a light one while Discord shows its light theme.
- Colors that the core mixes itself, colors inside pictures, and colors of moving parts, which the core sends as lists of numbers.
- Two colors of Discord with the same value and the same use. They always become the same color.
- The styles of a theme, except for the rules that fit Phoenix's views, see [Styles on Phoenix's screens](#styles-on-phoenixs-screens).

The layer's color tables come from Phoenix's own list of colors in Discord 361.7 (`bundle/phoenix/discord/colors.ts`): 481 colors with a value for each of Discord's four themes. The tests of the bundle and of the loader check the colors of a theme for Phoenix (`tests/phoenix.test.ts`, `PhoenixPainterTest.kt` and the other tests of the loader's `phoenix/theme` folder, and `EngineThemesTest.kt` with the built bundle on the engine). No test runs on a phone.

## Styles on Phoenix's screens

The [style sheets](styles.md) of the other client find a part of the app by its React component and its props. Phoenix has neither. But every view of Phoenix comes past Duskcord on its way to the screen, in a UI batch, with three things that a rule can ask for:

- Its kind, such as `view`, `text` or `image`.
- The views around it.
- For a part of the views, the name that Discord's code gave it, such as `composer.gift`. Phoenix calls it the accessibility id.

So a rule that asks for nothing else works in Phoenix too. This hides the gift button next to the text box:

```css
[accessibilityId="composer.gift"] {
    display: none;
}
```

The rules are the ones of the Styles page, of the theme and of plugins, in the same file and with the same order of winning as in the other client. One sheet can hold rules for both clients.

| Selector | Takes in Phoenix |
| --- | --- |
| `[accessibilityId="composer.gift"]` | The view with that name. `[testID="..."]` means the same. `^=`, `$=`, `*=`, `~=` and `i` work as in the other client, and `[accessibilityId]` takes every view with a name |
| `View` | The kinds `view`, `stack` and `flow` |
| `Text` | The kinds `text` and `markup` |
| `Image` | The kind `image` |
| `ScrollView` | The kinds `scroll`, `hscroll` and `list` |
| `TextInput` | The kind `input` |
| `markup`, `list`, `sheet` and the other kinds | A kind of Phoenix by its own name |
| `*` | Every view |
| `A B`, `A > B` | A view inside another one, or right below it |
| `:not(...)` | Views that the selector inside doesn't take |

A rule that names a component, another prop or `@me` is left out, and so is a message rule. The Styles page counts them.

| Property | In Phoenix |
| --- | --- |
| `display: none` | Hides the view. Another value shows it again |
| `background`, `opacity`, `border-radius`, `overflow`, `elevation` | As in the other client |
| `border-width`, `border-color` | Only where all four sides agree, as Phoenix draws one border around a view |
| `width`, `height`, `min-width`, `max-width`, `min-height`, `max-height` | Numbers, and `100%`. A width can be another share |
| `padding`, `margin` | Each side that the rule sets. The other sides stay as Phoenix has them |
| `transform` | `translateX`, `translateY`, `scale`, `scaleX`, `scaleY` and `rotate` |
| `color`, `font-size`, `font-weight`, `font-style`, `line-height`, `letter-spacing`, `text-align`, `text-decoration-line` | For the kinds that show text: `text`, `markup` and `input` |
| `tint-color` | For pictures |

What decides where a view sits among its neighbors is left out: `flex`, `align-items`, `position` and the like. Phoenix lays its views out with props that a style has no word for.

How it works:

- The bundle turns the rules into the form above and sorts them so that a later rule wins (`bundle/src/styles/phoenix.ts`). The layer says which props of Phoenix a style stands for (`bundle/phoenix/native/foreign.ts`). The bundle sends the rules with `duskcord.phoenix.styles.set`.
- The loader finds the views (`PhoenixStyler.kt` and the other files of the loader's `phoenix/style` folder). It reads every batch of the core and keeps the kind, the name, the parent and the children of each view. Where a rule holds, it puts an op behind the core's ops that sets the rule's props. The core's ops stay as they came.
- When the core sets a prop that a style holds, the style goes on top again in the same batch. When a rule goes away, the view gets back what the core gave it last.
- A style can only set the props in the table above, and each only with the kind of value that Phoenix reads there (`StyleProp.kt`). It can't set what a view shows, where a press leads or what a view listens to.
- Nothing of a view goes to the scripts: no name, no text and no event. The rules go one way, from the scripts to the loader.
- The ops of the styles pass the painter of the themes like every op. So a color of a style that is one of Discord's own colors follows the theme.
- Duskcord's own views are left to the bundle.
- A batch that the loader can't read stops the styles until the next start.
- If Phoenix closes by a crash while a set of rules is new on its screens, that set stays off them (`StyleGuard.kt`). Duskcord says so once. Other rules still show, so a changed sheet or a plugin that is turned off gets a next try. A set is new until it showed for 15 seconds and over 20 batches without a crash.
- Recovery mode sends no rules, as in the other client. Without the JavaScript engine there are no rules either, as the scripts read the sheets.

The names of the views are in [Phoenix's log file](#phoenixs-log-file-and-console). Discord can rename a view with any update, as it can rename a component of the other client.

The loader's tests run the built bundle with a sheet and with a plugin, and check the props that a small screen of Phoenix gets (`EngineStylesTest.kt`). No test runs in Phoenix itself.

## Messages and plugins

Many plugins work on messages. In the other client they patch Discord's `sendMessage` and `editMessage`, and listen to Discord's actions such as `MESSAGE_CREATE`. Phoenix sends and receives in its core. But the core asks its Java side for every request, and gets every message of Discord's gateway from it. The loader stands at that door (`PhoenixMessages.kt` and the other files of the loader's `phoenix/discord` folder), and the layer turns what passes into what plugins know (`messages.ts` and `gateway.ts` in `bundle/phoenix/discord`). So a plugin that works on messages runs unchanged.

A message that you send or edit:

- The loader looks at the requests of the core only while a plugin has a patch on `sendMessage` or `editMessage`. Of those it takes the ones that send a message to a channel or edit the text of one, by their method and address.
- The request waits, and the layer calls Discord's function with the channel and the text, the way Discord's own code calls it. The patches of the plugins run. What reaches the function behind them is what leaves: the same request with the new text. Every other byte of the request stays as Phoenix wrote it.
- A patch that returns without a call of the function keeps the message back. In its place Phoenix's Java side gets a request without headers and without a text, to an address on the phone where nothing listens. So nothing is sent, and Phoenix hears that the request failed. When Phoenix tries the message again, it fails again without a second question.
- A patch can ask first, with an alert. The message waits for your answer, for up to 2 minutes. In a chat, the alert is an Android dialog.
- Discord's word `@silent` at the start of a text works as in the other client. Phoenix's core takes the word off before the request. So a patch gets the text with the word, and a word that a patch adds becomes the flag of the message.
- A patch changes the text. Files, stickers and the message that it answers stay as they are.
- Scripts that don't answer within 4 seconds lose the message, which leaves as it came. After 3 such messages the scripts get no more until the next start. A patch that fails doesn't stop a message either: it leaves as it came.
- Duskcord can't send a message by itself in Phoenix. A call of `sendMessage` that no message of yours waits for fails.

What Discord's gateway tells:

- The loader passes on the gateway's messages of these kinds as they are: a new, an edited and a deleted message, and a new, a changed and a deleted channel or server. The layer dispatches Discord's action for each, so `onFluxEventDispatched('MESSAGE_CREATE', ...)` works.
- Of the first message of a connection, the loader takes only your id, name and avatar, and the ids and names of the servers and channels, with the member count of each server. `UserStore`, `ChannelStore`, `GuildStore` and `GuildMemberCountStore` answer from that. Nothing else of that message reaches a script.
- No other kind comes, and the other stores stay empty. Discord's action `CONNECTION_OPEN` is not dispatched, as Duskcord opens its setup guide after it, which only shows in Phoenix's settings.

So plugins see the texts of messages in Phoenix, as they do in the other client. What stays out of their reach, and out of the loader's:

- The loader never reads the value of a header of a request, where the sign-in of the account is. It reads the names of the headers and passes over the values by their length. A request that is held back leaves without any header.
- It never reads what the core sends to the gateway, where the sign-in is too.
- Nothing of a message goes to Phoenix's log file: no text, no name and no address.

The numbers of Phoenix's modules and their fields change with any update of Discord. The loader reads them at each start from the table of names in Discord's code (`HostFrame.kt`). A Discord without that table, or with other names for its requests, gets no patches on messages, and the log file says so.

If Phoenix closes by a crash while messages first go to the scripts, they get none from the next start on (`MessagesGuard.kt`), until the next version of Duskcord. Duskcord says so once. Messages are new for the scripts until 5 of them passed over 20 seconds without a crash.

The loader's tests send requests as Phoenix builds them through the built bundle with plugins, and check the bytes that leave (`EngineMessagesTest.kt`). The message plugins of the store run there too, each as the store builds it. No test runs in Phoenix itself.

## Phoenix's log file and console

With the engine, the Console page is the console of the other client. It shows what the scripts wrote, and "Save logs to a file" writes those lines to the console's files, with tokens, passwords, keys and e-mail addresses hidden as in the other client.

Besides that, Duskcord keeps its own lines about Phoenix (`PhoenixLog.kt`), the newest 500 of them. Without the engine, the Console page of Duskcord's section shows these lines. It works like the console of the other client:

- It shows the newest lines first, at most 200 of them, and filters them by level.
- Pause keeps the lines as they are and counts the new ones. Resume shows them.
- A tap on a line shows it whole, with a button that copies it.
- It copies the lines that show, opens the log files and clears the console.
- When writing the log file fails, it says why.

It has no search field.

The lines also go to a log file while "Save logs to a file" is on, as for the console's files. The file is one of those on the Log files page of both clients, with the same name and the same lines as the console's files. Its first line says "in Discord's Phoenix client".

For the file, the lines wait in memory from the start of the process, until Phoenix starts and Duskcord reads the switch. In the other client they wait until the process ends, at most 300 of them. With the switch off, the waiting lines are dropped. When the user turns the switch on in Phoenix, the file starts with the lines from then on. The lines tell:

- Whether Duskcord hooked Phoenix's bridge and found its prop table, and what went wrong if not.
- When the first batch of the core came.
- The accessibility ids that start with `settings.` in a batch, at most 30 per batch. Runs of 4 digits or more become `#`.
- The kinds and ids of the views above the logout row, the settings list and its navigator.
- The accessibility ids of the views on Phoenix's own screens, each once, at most 600 of them (`ScreenSurvey.kt`). Only ids of small letters, digits, dots, dashes and underscores count, and runs of 4 digits or more become `#`. An id is the only thing that Duskcord can find a view of Phoenix by, and which ids the screens have is only known on a phone.
- When Duskcord's section goes into the list, the presses on Duskcord's views and why a page can't open.
- The errors on batches, with the place where reading stopped.
- How long the engine's scripts took to load, and how much memory the engine uses once it runs.
- How many style rules change Phoenix's screens, and why they stop. Never a rule, a name or a value.
- Whether Duskcord found Phoenix's host names, when the first message went to the scripts, when they first changed or kept one, and how many servers and channels the gateway told of. Never a message, a name, an address or a header.
- Which of Discord's themes Phoenix shows, how many views hold colors when a theme comes or goes, and why themes stay off Phoenix's screens. Never the name of a theme of Duskcord, and never a color.
- An error that stopped a script or the engine, at most 4000 characters of it. What a script writes to its console doesn't go here. It goes to Android's log and to the console of the bundle.
- A link, a dialog or a request that failed for a script, with the kind of the error only.

They never hold a text that the user wrote or sees.

## Credit

The format of the batches and events, the way Duskcord finds the settings and adds pages to them, the layouts of the rows and pages, the props that hold colors, the names and values of Phoenix's colors, the format of the calls between Phoenix's core and its Java side, and the way a request waits and leaves later come from [Sunbird](https://github.com/sunbird-tools/sunbird), a mod for Phoenix. Its contributors license it under the EUPL-1.2. The compatibility clause of the EUPL-1.2 lets Duskcord distribute this code under the GPL-3.0, like the rest of Duskcord. The files with code ported from Sunbird say so at the top.

The JavaScript engine is [QuickJS](https://bellard.org/quickjs/), which the loader uses through [quickjs-kt](https://github.com/dokar3/quickjs-kt). quickjs-kt has the Apache License 2.0.
