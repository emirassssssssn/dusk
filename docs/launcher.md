# Launcher

The launcher is an Android app that installs a Discord with Duskcord on the user's phone, and keeps it up to date. This document is for people who maintain, build, or release it.

The network engine is part of Duskcord, so it comes with the launcher too. Users never need a separate APK for it, or root.

## How it works

The user presses one button. The launcher then does this:

1. **Download Discord.** It gets Discord's original APKs, about 225 MB, in the version that Duskcord is tested with, or in the one that the user chose (see [Discord versions](#discord-versions)). It first asks for a single byte of each file, as the answer says how large the file is. That way, the progress is that of the whole download from the start. Large files come over several connections at once (see [Several connections](#several-connections)). If a connection breaks, it goes on where it stopped.
2. **Check them.** Every APK has to be `com.discord`, all in the same and expected version, with a valid signature by one of Discord's own certificates. Discord publishes those in [assetlinks.json](https://discord.com/.well-known/assetlinks.json), and `Discord.kt` has a copy.
3. **Mod them.** The [Reseam](https://reseam.app) engine runs our patches from [android/patches](../android/patches) on the phone. They put Duskcord in with [LSPatch](https://github.com/JingMatrix/LSPatch) 1.2, and change the name, the icon, and the package name to `app.duskcord`.
4. **Sign them** with a key that the phone made for itself.
5. **Install them** with `PackageInstaller`. Android asks the user each time.

Because of its own package name, the result is a second app. The original Discord stays as it is, and the user doesn't have to remove it.

The finished files stay on disk until they are installed. If the user cancels, or the launcher gets closed, it offers them again. If Android finished the installation in the meantime, the launcher notices that and deletes them.

### Screens

| Screen | What it's for |
| --- | --- |
| Home (`HomeScreen.kt`) | What is installed, what is the newest, and one button for what to do about it: install, continue, update, or reinstall. A table has the versions of Duskcord, Discord and the launcher, each with its own status |
| Discord versions (`VersionsScreen.kt`) | Which Discord updates follow, the newest of each channel, any version to install by its version code, and the ones that were installed before |
| Installation (`InstallScreen.kt`) | The seven stages of an installation, with the amount, the speed, the time that is left, the file, the signature check, and the technical details |
| Updates (`UpdatesScreen.kt`) | The versions, the release with its tag, channel, date and size, how the update gets installed, the notes of the release by kind, and the latest three commits |
| Git Logs (`HistoryScreen.kt`) | Every commit of the repository, newest first, by day. A commit opens to show its whole message, hash, author, date, parents, and the files it changed |
| App details (`DetailsScreen.kt`) | What Android knows about the installed app. A touch copies a line |
| Settings (`SettingsScreen.kt`) | Language, black background, update checks, notifications, test builds, Discord versions, downloads, and the user's own Discord files |
| Diagnostics (`DiagnosticsScreen.kt`) | The phone, whether the servers can be reached, and a log |

The classes in `ui` only show a `State`, and tell an `Actions` interface what the user pressed. The activities connect them with `LauncherModel`, which does the work. It belongs to the process, so an installation goes on when the user leaves its screen. There is only one at a time.

Duskcord's mark shows the progress. It has four parts: three bands of the speech bubble for the download, the check and the modding, and the sun for Android's part. Each fills up with the real progress of its own part (`Run.kt`). Where nobody knows the progress, such as while Android asks the user, the part pulsates, and there is no number. Nothing is shown as done before it is, and "Installed" only comes after Android's answer.

The colors are in `res/values/colors.xml`, and the texts' styles in `res/values/styles.xml`. The icons are `res/drawable/ic_*.xml`: vector outlines on a 24 unit grid, all with lines 1.6 units wide and round ends, colored in code. They are only where they make something quicker to find, not next to every text. Green, orange and red are only for real states, such as "Up to date" or a failed check. Lavender is only for what the user can do next, and for what is new or in progress. The mark's own colors are only in the mark. Titles and numbers are in Montserrat. The files in `res/font` only have the characters of European languages.

The pictures come from the three files in `assets`. The mark and its outline (`MarkView.kt`, `ic_mark.xml`, `ic_mark_line.xml`) follow the shapes of `icon.png`, and the lettering on the home screen (`wordmark.xml`) is traced from `banner.png`. The launcher's own icon is the monogram of `monogram.png`. The modded Discord gets the mark as its icon (`app-icon-foreground.webp`), so the two apps are easy to tell apart on the home screen.

### What stays on the phone

The log has the steps of installations, update checks, and errors, without anything about the user. `withoutSecrets` takes addresses out of it that the servers made for this phone only. Nobody gets the log unless the user copies it.

### The user's own files

In the settings, the user can also choose Discord's original files (`.apk`, `.apks`, `.apkm`, `.xapk`), for when the download doesn't work. They go through the same checks. They can be of any Discord version, as long as all of them are of the same one.

### Why the phone does the work

Discord's code belongs to Discord, so nobody may publish a modded Discord APK. This way, we only publish our own code, and the phone gets Discord's part from elsewhere. **Never put modded Discord APKs into a release.**

## Where Discord comes from

`Discord.kt` has two servers, `proxy.vd.ushie.dev` and `tracker.vendetta.rocks`. Both were made for other Discord mods, and the second is for when the first doesn't work. The path is `/tracker/download/<version code>/<part>`, and the parts are `base`, `config.arm64_v8a`, `config.en`, and so on. They pass the request on to Google's servers, so the files are what Google Play has, also of older versions.

We don't control these servers. They could be slow, stop, or send something else:

- The launcher doesn't trust them. It uses a file only with Discord's own signature (step 2).
- They see the IP address of the phone, and which version it asks for. So does Google's server, which the phone gets the bytes from. The launcher sends nothing about the user.
- If both are down, the user can still choose files in the settings. For a server of your own, change `MIRRORS`.

### Several connections

The servers answer with a redirect to `play.googleapis.com`, which passes on to one of Google's download servers. One connection to that server is often much slower than the phone's line. Measured on December 24, 2026, from a computer in Turkey, with the launcher's own download code, on six Discord versions that the computer had never asked for: over one connection, five of the six large files came at 4 to 7 MB/s, and one at 24 MB/s. Over eight connections, all six came at 24 to 36 MB/s. All of Discord, with the checks, took 20, 43 and 58 seconds over one connection, and 11 seconds each time over eight. A user had reported 90 to 500 KB/s on a phone with a fast line. We can't measure there, so whether that is the same limit is open.

So `PieceDownload.kt` cuts every file above 4 MB into pieces of 4 MB, and gets them over up to 8 connections at once, each with a `Range` request:

- Every piece has a file of its own, `<name>.<first byte>-<last byte>.part`, next to the file that they become. What has arrived of a piece stays for the next try, also after the launcher was closed. A file that one connection began is cut into pieces first. Once all pieces are complete, they are put together, and only then is the file checked.
- The first answer says where the server passed the request on to. The other requests go to that address directly, so the two servers get no more requests than before. Google's address has the phone's IP address and an end time in it. When it stops working, the launcher asks the server for a new one, which doesn't count as a broken connection. The launcher only keeps the address in memory.
- A connection that fails as often in a row as the user allows in the settings leaves, and the others take its piece. That also covers a server that doesn't take this many connections. The download fails when every connection has left and none of them got anything. If they got something, new ones start, unless the user turned the retries off.
- A server that answers a request for a part with the whole file gets one connection, as before. So do small files, and servers that don't say how large a file is.
- If a server has a file of another size than the server that was asked first, what is there is thrown away, and the download starts over with what this server says. Pieces of two files are never mixed.
- The journal in the diagnostics says for each file how many bytes came, how long it took, and over how many connections.

Duskcord's own files and a new launcher come from GitHub the same way (`Opener.download` in `Release.kt`). Their digest is checked on the whole file afterwards.

`/tracker/index` says the newest version code of each channel: `{"latest":{"alpha":360209,"beta":359123,"stable":359024}}`. The launcher reads at most 64 KB of it, and ignores a version whose code isn't of its channel.

They only have the split for English, and for one screen density (`xxhdpi`). Android scales images for other screens. Discord's own texts are in the base APK in all languages. Only a few texts of Android's libraries, such as those for screen readers, can be in English.

## Discord versions

A version code has six digits: the major version, the channel, and the minor version. In 360209, that's 360, 2, and 09, so "360.9 - Alpha". The channels are 0 for Stable, 1 for Beta, and 2 for Alpha. `DiscordVersions.kt` makes the name from the code, and the tests check it against real APKs of all three channels.

The patches name one Discord version, the one that Duskcord is tested with. The user can choose in the Discord versions screen what updates follow:

| Choice | What the launcher installs and offers as an update |
| --- | --- |
| Tested with Duskcord | The version that the patches name. This is the default |
| Stable, Beta, or Alpha | The newest version of that channel, from `/tracker/index` |
| Highest version | The highest of the three |

Updates never go back to an older version. If the installed Discord is newer than what the choice says, it stays, and the launcher shows it as up to date. When the user picks another choice than the first, the launcher first asks whether they really want versions that aren't tested. The home screen and the table say "not tested with Duskcord" for such a version.

The user can also install any version by its version code, also an older one. The launcher first asks the servers whether they have all parts of it for this phone, and how large they are, without downloading anything. The screen also has the tested version, and up to eight versions that were installed before, to install with one touch. Before any of these, a question says what it means: whether the version is tested, whether the user stays signed in, and whether updates take it away again. Android only installs an older version after the installed one is removed, which signs the user out. The launcher asks for that separately, as for a foreign app.

For any version other than the tested one, `Patcher.kt` runs the patches with `ignoreVersions`, as the patches themselves still name the tested one. Old launchers read the same patches, and keep installing the tested version.

With notifications turned on, the daily check also tells the user about a newer Discord on what they follow, but only if there is no new Duskcord.

## Keys

There are three, and they have nothing to do with each other:

| Key | What it signs | Where it is |
| --- | --- | --- |
| Release key | The launcher and Duskcord's APK | `KEYSTORE_FILE`, on the maintainer's computer |
| Patches key | `duskcord.reseam`, our patches | `PATCHES_KEY_FILE`, on the maintainer's computer |
| Phone key | The modded Discord | Made on each phone (`SigningKey.kt`) |

**Keep the first two, and the password, safe in more than one place.** Installed launchers only take updates that are signed with both. Without them, every user has to install a new launcher by hand.

With one phone key for everyone, it would have to be inside of the launcher, and anyone could take it and make an app that Android accepts as an update of the modded Discord. Backups leave the phone key out. If the user removes the launcher, the key is gone. The next update then needs the modded Discord to be removed, which signs the user out of it. The launcher explains that first.

## Updates

The home screen shows what is installed, and the newest version. If there is something newer, the button becomes "Update". The user stays signed in.

Builds with the Gradle property `duskcord.repository`, as `owner/name`, look for updates in that GitHub repository's latest release, and in its newest test build if the user wants those, see [Test builds](#test-builds). They do so when the user opens the launcher, at most every 15 minutes, unless the user turned that off, or when the user asks for it. With notifications turned on in the settings, they also do so once a day while the launcher is closed, and the notification opens the updates and looks again. As long as the repository has no release, the launcher says so, and installs the Duskcord that it came with. Without the property, the launcher never looks for updates, and only connects to the servers above. The release workflow sets it.

An installation looks too, right before it starts, unless there is a look of the last minute. The main button also says "Update" for a newer Discord alone, and it is there before the look at the launcher's start is over. So the installation waits for the look, at most 10 seconds, and then brings the newest Duskcord. Without an answer it goes on with the Duskcord that it has, and the home screen says afterwards that the look failed. Two things that the look can find are left to the user, and the installation then ends before it changed anything. One is a new launcher, which the home screen then offers first. The other is a download over mobile data that nobody asked about, for those who want that question. Before launcher 2.4.2, a press on the button during the look installed the newer Discord with the Duskcord that the launcher had.

Each release has an `update.json`, written by `.github/scripts/update-metadata.py`:

```json
{
  "format": 1,
  "package": "app.duskcord.xposed",
  "versionName": "1.4.0",
  "versionCode": 10400,
  "date": "2026-12-25",
  "changes": {
    "en": { "new": ["..."], "improved": ["..."], "fixed": ["..."] },
    "tr": { "new": ["..."] }
  },
  "certificateSha256": "<64 hex digits>",
  "discord": { "versionName": "352.6 - Alpha", "versionCode": 352206 },
  "launcher": { "versionName": "1.1.0", "versionCode": 10100 },
  "files": {
    "app-release.apk": { "url": "https://...", "size": 123, "sha256": "<64 hex digits>" },
    "duskcord-launcher.apk": { "url": "https://...", "size": 123, "sha256": "<64 hex digits>" },
    "duskcord.reseam": { "url": "https://...", "size": 123, "sha256": "<64 hex digits>" }
  }
}
```

The launcher uses a download only if all of this is true:

- The address is HTTPS, and Android accepts its certificate.
- `versionCode` is higher than what the launcher has, so nobody can push an old version.
- Each file has exactly `size` bytes, and the digest `sha256`. That holds for files that came in pieces too, as the digest is of the whole file.
- The package name and the version inside of the APK are the expected ones, and the patches are for the Discord version in `discord`.
- The APK's signature is valid, and made with the key that the launcher itself is signed with.
- The patches are signed with the same key as the ones that came with the launcher.

The last two points prove who made the update. The address and the digests could come from someone who took over the download server, but the keys can't.

If only Duskcord or the patches are new, the launcher downloads those (about 19 MB), and Discord only if its version changed. A new launcher (about 37 MB) comes first, as it brings the newest Duskcord with it.

### The Updates page in Discord

Duskcord itself reads the same file, for **Settings** > **Duskcord** > **Updates**. It only compares `versionCode` with its own and shows `date` and `changes`. It downloads and installs nothing: the **Update** button opens the launcher, which does all the checks above.

`date` and `changes` are the entry of this version in `bundle/src/updates/changelog.json`, which the app is also built with. After an update, the app shows that entry once in a window. The launcher doesn't read the two fields. A release without an entry still installs, and the page then says that it came without a list of changes. Launchers read at most 64 KB of the file, so the script refuses to write more than that.

The loader fetches the file, and nothing else: only `https://github.com/<owner>/<name>/releases/latest/download/update.json`, at most 256 KB, without anything of Discord in the request. The app asks once a day when it starts, unless the user switched **Look for updates by itself** off, and when the user taps **Check now**.

### Test builds

Test builds come before a stable release, for those who want to try what is new early. They are off by default. **Settings** > **Test builds** in the launcher turns them on, after a question that says what they are. The launcher then looks at the newest test build too. It takes the test build when its `versionCode` is higher than that of the latest release. Otherwise the latest release wins, also when both have the same version. The home screen, the updates and the daily notification say when an update or the installed Duskcord is a test build. The updates then show the notes of the test build's own release, and its channel is "Test build".

A test build is a GitHub pre-release with its own tag and the same files as any release. GitHub never makes a pre-release the latest one, so launchers without test builds, and Duskcord's own Updates page, never see it. The launcher finds it through one more pre-release, with the tag `test-builds`. That release only holds the `update.json` of the newest test build, whose addresses point to the files in the release of that build. The launcher reads it from `https://github.com/<owner>/<name>/releases/download/test-builds/update.json`, and checks it and its files like those of any release. A test file that the launcher can't get or can't read, or that names another key or lacks a file, is left out, with a line in the log. The latest release still comes then.

Turning test builds off doesn't go back to an older version. An installed test build stays until a release with a higher `versionCode` comes, and the launcher says so when the user turns them off. On **Settings** > **Duskcord** > **Updates**, the app says that it is a test build when its version is newer than the latest release. The diagnostics say whether test builds are on.

To make test builds:

1. Run the release workflow with **Test build** ticked. It makes a pre-release, and puts its `update.json` into the `test-builds` release, which it makes the first time.
2. Give each test build a higher `versionCode` than the latest release, and a name of plain numbers, such as `1.17.0`, as the app reads the code from the name. Give the next release a higher one than each test build before it, or users of those test builds wait for a later release.
3. To make a test build the stable release, edit its release on GitHub. Untick **Set as a pre-release**, and tick **Set as the latest release**. Every launcher then offers it. The `test-builds` release can stay as it is, as the latest release wins a tie.

### Supporting a new Discord version

1. Change the version in `android/patches/apps/discord/patch/src/main/kotlin/app/duskcord/patches/discord/Discord.kt`.
2. Run `launcher/src/test/fixture/build.sh`, which makes the small app for the tests in the same version. With a version code and a name, such as `build.sh 360209 "360.9 - Alpha"`, it makes `discord-<code>.apk` instead, for the tests with another version.
3. Run the tests with the real Discord, see below. They also show whether the servers have this version.
4. Install the result on a phone, and try it.
5. Run the release workflow with a higher version. The launchers then offer the update.

The launcher also shows the notes of the latest release, or of the test build that it goes by, and the latest commits, which it gets from GitHub's API. GitHub writes the notes from the pull requests, and sorts them by the labels in `.github/release.yml`: `feature`, `enhancement`, `bug`, and `security`. The launcher knows those groups, and shows their titles in the user's language. Other headings stay as they are. The notes themselves aren't translated.

### Upgrading the engine

The engine's version is in three places, which belong together: `android/patches/settings.gradle.kts`, `reseam` in `gradle/libs.versions.toml`, and the digests of the command line tool in `settings.gradle.kts`. Older launchers can't use patches that are packed with a newer engine, so raise the launcher's version too.

We stay on 1.1.0 for now. Since 1.2.0, the engine adds a component to every app that reports crashes to Reseam's own manager app, which we don't use.

## Build

You need the Android SDK, JDK 25, and the Deno version from `bundle/.dvmrc` on `PATH`. The patches can only be packed on Windows and Linux with a 64-bit Intel or AMD processor. On other systems, the launcher is left out of the build.

```sh
# Builds Duskcord and the patches too, and puts them into the launcher.
./gradlew :launcher:assembleRelease -Pduskcord.repository=emirassssssssn/dusk
./gradlew :launcher:testDebugUnitTest
```

The APK is in `launcher/build/outputs/apk/release`. The build downloads Reseam's command line tool and LSPatch once, and checks their digests.

Release builds are signed with the keys from the environment, or from `signing.properties` in the repository's root. Git ignores that file:

```properties
KEYSTORE_FILE=C:/path/to/duskcord-release.p12
KEYSTORE_PASSWORD=...
KEY_ALIAS=...
KEY_PASSWORD=...
PATCHES_KEY_FILE=C:/path/to/duskcord-patches.key
```

Without `PATCHES_KEY_FILE`, the build makes a key of its own. That's fine for trying things out, but such a launcher doesn't take the updates of real releases.

The release workflow needs the same as secrets: `KEYSTORE` and `PATCHES_SIGNING_KEY` are the two files in Base64, and `KEYSTORE_PASSWORD` and `KEY_PASSWORD` are the passwords. `KEY_ALIAS` is a variable.

For a new launcher version, raise `versionCode` and `versionName` in `launcher/build.gradle.kts` by hand. The release workflow only raises Duskcord's own.

### Git Logs

Builds with `duskcord.repository` read the repository's commits from GitHub's API, without an account or a token: 30 at a time, and the next 30 when the user scrolls near the end. The figures at the top are the default branch, the tag of the latest release, and the number of commits, which comes from the `Link` header of a list with one commit per page. A commit's files and lines are only asked for when the user opens it.

GitHub answers only 60 requests an hour from one address without an account, and requests that it answers with "not modified" count too. So `GitHub.kt` keeps the answers while the launcher runs: the commits for 5 minutes, the branch for an hour, and a commit's files for good, as they never change. After that, it asks again with the answer's `ETag`. When the limit is reached, the screens say until what time, from `X-RateLimit-Reset`. Answers are refused above 1 MB, or 8 MB for the files of a commit.

The kind of a commit, and its icon, only come from what its message says: a prefix like `fix:` or `feat(themes):`, a first word like "Fix" or "Refactor", or more than one parent for a merge. Other commits get a plain icon, and no kind.

## Tests

The unit tests run the real engine with our real patches and the real Duskcord APK, on a small app in place of Discord. With a folder in `DUSKCORD_TEST_DOWNLOADS`, they also download the real Discord to it once, and mod that:

```sh
DUSKCORD_TEST_DOWNLOADS=/path/to/a/folder ./gradlew :launcher:testDebugUnitTest
```

Tested on December 16, 2026, on a Windows computer, the Git log and the new screens on December 18, the Discord versions on December 20, and the downloads in pieces on December 24:

| What | Result |
| --- | --- |
| Unit tests | 116 passed, with `DUSKCORD_TEST_DOWNLOADS` |
| The Git log's GitHub code, against a server on the computer: pages, the number of commits, kept answers asked for again with their `ETag`, GitHub's limit with its end, and answers that are too large | Right |
| The answers that the Git log reads, compared with real ones from GitHub for this repository | Same fields |
| Discord 352.6 downloaded from the real servers, checked, and modded by the launcher's own code | All four APKs signed, with the right package, versions, and Duskcord |
| Discord 360.9 Alpha, the newest from `/tracker/index`, asked for without downloading, then downloaded, checked, and modded with `ignoreVersions` | Same size as asked for. All four APKs signed, with the right package, versions, and Duskcord |
| The same two tests with the downloads in pieces, where the newest Discord was 361.4 Alpha | Same |
| Six more Discord versions from the real servers, three over one connection and three over eight, checked against Discord's signature | All files right. 20, 43 and 58 seconds over one connection, 11 seconds each over eight |
| A file in pieces from a server on the computer that slows every connection down | The same bytes, and more than twice as fast over eight connections as over one |
| Pieces with connections that break, a server that refuses more than two connections, one without ranges, one without the file, one with a file of another size, and one that passes on to an address that stops working | Complete and correct, or refused, and nothing left on the disk that shouldn't be |
| Pieces that an earlier try left, a file that one connection began, and a try that ended while the pieces were put together | Only what was missing is asked for |
| Discord 360.9 compared with 352.6, without a phone: the Hermes bytecode version of its JavaScript, the Java classes and the strings that Duskcord looks for, and the JavaScript modules and names that Duskcord, its plugins and our plugins use | All the same, or there. That doesn't prove that it runs |
| `/tracker/index` from both servers, with errors, wrong answers, and answers that are too large | The second server is used, wrong versions are left out |
| What each choice installs and offers, with and without the newest versions known, and with a newer or older Discord installed | Never older than what is installed, unless the user chooses a version |
| Downloads that break off, continue, start over, or come from the second server | Complete and correct |
| Canceling during a download, during the checks, and with connections made to behave like Android's | It ends, and nothing that was downloaded is lost |
| Canceling a download in pieces | Every connection ends, nothing writes afterwards, and the next try goes on from there |
| Servers that don't say how large a file is | Downloaded, without a percentage |
| Files with a foreign signature, another version, or another app, and web pages in place of files | Refused |
| Updates with a wrong size, digest, version, package, or key, and changed patches | Refused |
| The files of a release, made by the same steps as in the workflow, read by the launcher's update code | Accepted |
| What an installation does after its own look for updates, and its wait for a look that ends in time, takes too long, fails, or is canceled | A newer Duskcord goes into the installation. A new launcher, and a download that nobody asked about, are left to the user. The wait ends at its limit, and the look goes on |
| Memory for modding Discord | About 430 MB in total, and less than 64 MB of it for Java |
| Every class and method that the patches take from the launcher | All there |
| Every framework call in the APK, compared with the API of Android 9 | All exist, are behind a version check, or belong to parts of libraries that the launcher doesn't use |
| All screens in all of their states, the Git log included, drawn by the launcher's own code in Android Studio's layout engine, in Turkish and English: 320 to 1024 dp wide, upright and sideways, and with text of up to twice the size | Nothing cut off. Words only break where text twice the size doesn't leave room for them, such as long file names |

Not tested yet:

- **The Git log and the new screens on a phone,** and with GitHub's real limit reached.
- **Discord versions other than 352.6 and 360.9 with Duskcord on a phone.** Discord 360.9 Alpha ran on a phone on December 20, 2026. Its renamed kinds of text broke Duskcord's plugin page until Duskcord 1.11.1. Other versions can break other parts.
- **The launcher's whole way on a phone.** The modded Discord has started on a real phone, Duskcord's settings opened in it, and updates of Duskcord and Discord arrived there. Broken downloads and other phones have only been tested on the computer, where the emulator does not run.
- **Downloads in pieces on a phone.** They ran with Java's connections on a computer. Android has its own. Their source (`HttpURLConnectionImpl` and `HttpEngine` in Android's copy of OkHttp) keeps the `Range` header across a redirect, gives the address after it, and ends a connection that is still being made. That is reading, not a run on a phone. Without the address after a redirect, every piece would go through the two servers, and still arrive.
- **The look before an installation on a phone.** Its decisions are unit tests. How it fits into an installation is reading, as the tests have no Android.

## Limits

- Android 9 or above, as LSPatch needs it. Duskcord itself runs on Android 7, but not through the launcher.
- Phones with 64-bit or 32-bit ARM processors, and 64-bit Intel or AMD ones.
- Discord needs about 225 MB for the download, and modding it about 700 MB more for a moment.
- The launcher has to stay open while it works. Android may stop it in the background. It then goes on where the download stopped.
- LSPatch aligns its native library for 4 KB memory pages. On phones with 16 KB pages, the modded Discord may not start. The launcher says so there.
- Google Play can't update the modded Discord, and some of Google's services may not work in it, as it has another package name and signature. Push notifications are the one to try first.
- Google Play Protect may warn about the modded Discord, as it doesn't know its signature.

## Licenses

LSPatch is licensed under the GPL-3.0, like this project. The patches and the Reseam engine are licensed under the AGPL-3.0-or-later, "Copyright (C) 2026 Cossale and Reseam contributors". The GPL-3.0 allows this combination in its section 13. The launcher's settings show this notice, which has to stay.

The typeface Montserrat is licensed under the SIL Open Font License 1.1. The launcher shows that license too, and has it in `res/raw/montserrat_license.txt`.
