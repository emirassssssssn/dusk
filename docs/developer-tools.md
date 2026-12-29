# Developer tools

These tools help you find out what the app and its plugins do. They are in **Settings > Duskcord > Developer**, and they are part of the app, not plugins.

## Console

The console shows what the app logs while it runs: Duskcord itself, Discord, and plugins.

- Open it with **Settings > Duskcord > Developer > Console**, or with the command `/console`.
- It keeps the newest 3000 lines in memory. They are gone when the app closes, unless the log file is on.
- The buttons above the list show one level: errors, warnings, info or debug. The search finds a text or the ID of a plugin.
- Pause holds the list still. The page says how many new lines wait.
- Tap a line to read all of it. Hold a line to copy it.
- **More** copies the lines that are shown, opens the log files, and clears the console.

Where the lines come from:

| Source | What it is |
| --- | --- |
| The app | Everything that reaches the logger of React Native: Duskcord's own messages, and `console.log` and the other console methods of Discord and of plugins |
| A plugin | The plugin's own `logger`, with the ID of the plugin next to the line |
| Crash | An error that closed the app, with its stack |

Discord's own code logs through a class named `Logger`. In a release of Discord, those lines go to a store inside Discord and not to the console. The logger of a plugin is a `Logger` too, so Duskcord sends its lines to the console as well.

## Log files

With **Save logs to a file** on, the console also goes to a file on the phone. Only the Android app has this.

- It is off until you turn it on.
- Each start of the app writes a new file. After 1 MB, the file goes on in a second part.
- The newest 10 files stay, up to 10 MB in all. Older ones are deleted.
- Lines wait up to 2 seconds, then go in one write. The waiting lines go at once when the app leaves the screen, and right before the app closes after an error. So the file has the lines right before a crash.
- An error can close the app before its settings are loaded. Then Duskcord reads the saved switch by itself, and if it was on, the lines so far and the error go to a new file.
- If writing fails three times in a row, the file stops and the console says why. Turn the switch off and on to try again.
- **Settings > Duskcord > Developer > Log files** lists the files. You can read one, copy it, delete it, or save it to `Download/Duskcord` as a text file. On Android 9 and older a save needs the storage permission, which Discord asks for when you save a picture. Without it, the page says where to allow it.
- The files are in the app's own storage, in `files/duskcord/logs`. Other apps can't read them there.

## Element inspector

The inspector shows what a part of the screen is made of: the name of its component, its style, its props, and where it is.

- Open it with **Settings > Duskcord > Developer > Element inspector**, with the command `/inspect`, or from **More** in the console.
- Touch the screen and move your finger. A frame shows the part under it, with its name and size. Let go to pick that part. While you pick, the app gets no touches. **Cancel** or Back stops picking.
- The panel shows the part you picked, in three tabs:
  - **Style**: the style it was drawn with, merged into one list. A component without a style of its own shows the style of the first native part inside it, and says which part that is.
  - **Props**: what it was given, in order. A list of children shows the names of the parts in it.
  - **Layout**: where it is and how big it is, in dp from the top left corner of the app, and which native view draws it.
- Under the name of a component, the panel shows the module that exports it, when there is one. Tap it to open that module in the module browser.
- The names above the tabs are the way from the top of the app down to the part. Tap a name to inspect that part.
- The buttons at the top of the panel are, in order: the arrow up goes to the parent, the copy button copies the details as text for a bug report or a theme, the brush starts a [style rule](styles.md#pick-a-part) for the part, the magnifying glass picks another part, the arrow down hides the panel, and the X closes the inspector.
- With the panel hidden, only a few buttons stay at the side of the screen, and the app works as always. So you can go to another screen and pick a part there.
- Back closes the inspector while the panel shows.

What it can't do:

- Some screens open in a window of their own, with React Native's `Modal`. The inspector draws in the main window of the app, so it can't pick parts in such a window, and its panel stays behind it.
- Discord draws the messages of a chat with a native list of its own. The inspector sees that list as one part, without the messages in it.
- It needs React Native's new architecture, which Discord uses. Without it, the inspector says so and doesn't start.

The inspector reads only what the app has drawn already. It changes nothing by itself, and sends nothing anywhere. The brush only writes a rule on the Styles page.

## Module browser

Discord's app is made of modules: one for each file of its code, and more for the libraries it uses. The module browser shows them, and what each one exports.

- Open it with **Settings > Duskcord > Developer > Modules**, or with the command `/modules`.
- Search by part of a path, by a name in the exports, or by the ID of a module. The buttons above the list show all modules, the loaded ones, the ones not loaded yet, or the ones that failed.
- Only the files of Discord itself have a path, such as `modules/chat/native/ChatInput.tsx`. A library shows as a number.
- Tap a module to see its page: its ID, state and path, what it exports, the modules it imports, and the modules that use it. Tap a member of the exports to see what is inside it, and a module in a list to go to it.
- A store, and any object made from a class, shows the names of its methods, such as `getCurrentUser`.
- **Copy** gives code for a plugin that finds the module: by its path, or by names that only its exports have, such as `lookupModule(withProps('getDMFromUserId'))`. It also copies the path, the ID, or the way to a member.

The browser reads only what is there already:

- It never loads a module. A module that isn't loaded yet shows no exports.
- It calls no function. A getter shows as one, and runs only if you tap it and say yes, as it runs code of the module.
- The names of a finder by names are unique among the modules loaded now. A module that loads later can have the same names, so a finder by path is better when there is one.
- IDs change with each version of Discord. A plugin should use paths and names, never IDs.

## Computer link

The computer link shows the phone's console on a computer, and runs code that you type there in Discord on the phone. It is for writing plugins: try an idea at once, without a new build. It is only on Android.

### Start it

1. On the computer, run `deno run link` in the `bundle` folder of Duskcord's source. It shows the addresses of the computer and a code, such as `K7QM-2XR9-HT4P`.
2. On the phone, open **Settings > Duskcord > Developer > Computer link**, or use the command `/link`. Type the address and the code, tap **Link**, and say yes to the warning.
3. Type code on the computer and press Enter. The result shows under it, with the time it took. The phone's console lines show there as they come.

The phone and the computer must be on the same network. The first time, Windows can ask whether Deno may use the network: allow it for private networks. For another port, run `deno run link --port 4042` and type the address with the port, such as `192.168.1.20:4042`.

### On the computer

- Code runs as one expression first, so `1 + 1` gives `2`. Code of more statements gives what it returns. Code with `await` waits for the promise, for at most 30 seconds.
- `duskcord` is the plugin API, the same object that a plugin gets, and `hidden` is the hidden API.
- Results look like they do in a console, two levels deep. A getter shows as `[Getter]` and doesn't run, so that showing a value runs no code of the app.
- `.paste` takes code of many lines, until a line with `.end`. `.run file.js` runs a file. `.logs` shows or hides the console lines, `.code` makes a new code, `.unlink` ends the link and `.exit` quits. `.help` lists them.
- `.devtools` opens the app's screens in [React DevTools](#react-devtools), and `.watch` runs a [plugin from its folder](#plugins-from-the-computer).

### React DevTools

React DevTools shows the screens of the app as a tree of parts, with the props, state and hooks of each part. Over the link, it shows Discord on the phone.

1. Link the phone.
2. On the computer, run `npx react-devtools` in another terminal. Its window opens and waits.
3. Type `.devtools` at the prompt of the link. For a React DevTools on another port, add the port, such as `.devtools 8098`.
4. The window shows the screens of the phone. Pick a part in the tree, and the phone puts a frame around it.

`.devtools stop` ends it, and so does closing the window. It also ends with the link.

- The link takes the code of DevTools from the window on the computer, and the phone runs it. So both sides always have the same version.
- That code stays in the app until Discord restarts. Between two runs of DevTools it does nothing, as React's calls don't go to it then. To use another version of React DevTools, restart Discord.
- Discord uses a release build of React. So the profiler doesn't work, and you can't change the props and hooks of function components.
- The buttons that log a part in the console, or keep a value as a global, do nothing. The phone drops them, as the console doesn't hide what was typed in a password field.
- While DevTools runs, each change of the screen goes to the computer. The app can be slower then.

What DevTools sends passes a filter on the phone first:

- Each text in it passes the same filter as the console, see [What is hidden](#what-is-hidden). The value of a key with a name such as `token` or `password` is hidden, whatever it holds.
- A text field for a password or a code shows nothing of what was typed in it: not its props, and not its state and hooks. This covers fields with `secureTextEntry`, and fields with a `textContentType` or an `autoComplete` for a password or a one-time code.
- What is typed in such a field is also hidden in the other parts, such as in the state of the screen around it. It stays hidden until DevTools ends, also after the field is gone, as the next screen of a login can still hold it. A text of 4 characters or more is also hidden inside longer texts.
- The phone never sends a message that it can't check. It ends DevTools instead, and says why.

The phone finds what was typed through the props of the field, and through the props and state of the components that draw it with the same props. React Native's own text field is one of them. It keeps the text itself when it gets no value. The phone looks at the fields as DevTools starts and as the screen changes, at most four times a second. So the phone can miss a text that is on screen for less than a quarter of a second, and a text typed before DevTools started in a field that is gone by then. A field that keeps its text only in the native view gives nothing, so the same text in the state of another part can show. Don't type a password while DevTools runs.

### Plugins from the computer

`.watch` runs a plugin from its folder on the phone, and runs it again each time you save a file of it. So you see a change in a second, without a ZIP file and without installing it.

1. Link the phone.
2. Type `.watch` with the folder of the plugin, such as `.watch plugins/my-plugin`. The folder is like the ones in [Write a plugin](plugins.md#write-a-plugin).
3. Change a file of the plugin and save it. The terminal says whether the plugin started on the phone, or shows its error.

`.unwatch my-plugin` stops a plugin, by its ID or by its folder. `.unwatch` alone stops all of them. You can watch more than one plugin at once, and you can start watching before the phone links.

- The link builds the plugin with the same build and checks as `deno run plugins`, but makes no ZIP file. A build error shows in the terminal, and the phone keeps the last code.
- The phone runs the plugin from memory and doesn't install it. So it is gone when the link ends or Discord restarts. Its settings stay on the phone, in the storage of its ID, for its next run.
- The plugin shows in the **Plugins** list with a screen icon, and the bar of the link counts it. Switching it off on the phone ends it. The link sends it again at the next change of its folder.
- A plugin with the ID of an installed plugin takes that plugin's place while it runs, with that plugin's settings. When it ends, the installed plugin comes back as it was, and starts again if it ran before. If you switch it off on the phone, the installed plugin comes back switched off. Duskcord's own plugins, and installed plugins that are switched off, can't be replaced.
- Plugins on the phone that need it stop with it at each run, and start again once its new code runs. While its code fails, they wait. When it ends, they start again with the installed plugin, unless you switched it off on the phone.
- A start that doesn't end in 15 seconds is stopped, and the terminal says so. That start may still go on in the app, so restart Discord before you run the plugin again.
- The phone checks the `dependencies` of the manifest, as it does for an install: the version of the plugin API, the version of Discord, and the plugins that it needs, which must be installed and on. If one doesn't match, the terminal says why.
- Installing a plugin with the same ID on the phone ends the one from the computer.
- After three crashes in a row, Discord runs once with Duskcord's default plugins only. Then the phone takes no plugin from the computer until Discord restarts.

### Safety

While a computer is linked, it can run any code in Discord on the phone: it can read your messages and act as you. Link only your own computer. If someone asks you to link to theirs, don't: they want your account. So the link is made like this:

- The phone links only when you tap **Link** and say yes to a warning, never by itself. While it is linked, a bar at the top of every screen says so, with a button that ends the link.
- The link ends when the app's JavaScript starts again, as after a reload. The app then offers to link again, and links only if you tap the button.
- The phone takes only an address in numbers on your own network: `10.x.x.x`, `172.16.x.x` to `172.31.x.x`, `192.168.x.x`, `169.254.x.x`, or an IPv6 address from `fc00::` to `fdff::`. It takes no names and no address on the internet. The computer sends away whatever connects from outside the network.
- Both sides prove that they know the code before anything else is sent, and the code itself never crosses the network. A key made from the code (PBKDF2 with SHA-256, 65,536 rounds, with new random values for each link) seals every message with AES-256-GCM, so others on the network can't read or change them.
- After three tries with a wrong code, the computer makes a new code. It takes one phone at a time.
- Discord's own rules for network traffic stay as they are. The link has a socket of its own, which the network engine of Duskcord leaves alone.

The phone sends the computer the versions of Duskcord, Discord and Android, the console lines, and the results of the code. While they run, it also sends what React DevTools shows, and whether each plugin from the computer started. All of this passes the same filter as the console, and lines logged with `logDangerously` stay on the phone.

## What is hidden

Every line passes a filter before the console keeps it, and so does every line of the element inspector, the module browser and the computer link. So the console, the log files, the inspector, the module browser, what the link and React DevTools send and all that you copy are without these:

- Discord tokens, also the old two factor kind, JSON web tokens and `Bearer` tokens
- the token in the address of a webhook or an interaction, also in an encoded address
- the whole value of the headers `Authorization`, `Cookie`, `Set-Cookie`, `X-Fingerprint` and `X-Captcha-...`, whatever kind of key it is
- values whose name has one of these words in it: `token`, `password`, `passcode`, `secret`, `api_key`, `private_key`, `access_key`, `signing_key`, `ticket`, `captcha`, `session_id`, `credentials`, `backup_codes`, `mfa_code`, `totp`, `cookie`, `authorization`. So `access_token`, `passwordConfirm` and `x-api-key` are hidden too. This works in plain text, in JSON, in JSON inside a string, in forms and in pairs such as `['token', value]`.
- e-mail addresses, also with letters beyond English and with an encoded `@`

The inspector and React DevTools never show what was typed in a field for a password or a code.

A plugin's logger has two methods for lines with personal data: `logDangerously` and `verboseDangerously`. Their lines show in the console, but they never go to a log file.

The filter can't know everything. A log can still have user names, server names or the text of messages. Read a log before you share it.

The console sends nothing anywhere by itself. Lines leave the phone only when you copy or save them yourself, or while you have linked the phone to a computer.

## For plugin authors

Use the `logger` of your plugin (`start({ logger })`). Its lines show in the console with the ID of your plugin, and the search finds them by that ID.

For a line that has personal data, use `logger.logDangerously` or `logger.verboseDangerously`. The console shows it, and no log file gets it. Never log a token, even this way.

Values look like they do in a console: objects to three levels, at most 30 items each, and at most 4000 characters in one line.
