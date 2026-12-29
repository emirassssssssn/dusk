# The bundle

This folder builds `duskcord.bundle`: the TypeScript part of Duskcord, compiled to Hermes bytecode. It runs inside the official Discord app, and holds the plugin system, Duskcord's pages, the themes and the built-in plugins.

The bundle can't run alone. A loader from this repository starts it, and every release of a loader has the bundle inside. To use Duskcord, see the [README](../README.md) of the repository.

## Commands

All of them run in this folder, with [Deno](https://deno.com) in the version that `.dvmrc` names.

| Command | What it does |
| --- | --- |
| `deno install` | Gets the dependencies. Run it once, and again after `deno.lock` changes. |
| `deno run build` | Builds `dist/duskcord.bundle` |
| `deno run build --dev` | Builds it with debugging on. That one is slow, so don't release it. |
| `deno run dev` | Starts the development server, which builds again when a file changes |
| `deno run dev --prod` | The same, with release builds |
| `deno run test` | Runs the tests |
| `deno x tsc -p . --noEmit` | Checks the types. Build first, as some types come from the build. |
| `deno run plugins` | Builds the plugins of `plugins` into `dist/plugins` |
| `deno run plugins:check` | Checks those plugins against the rules of the shared repository |
| `deno run types` | Writes the types for plugin authors into `dist/types` |

The addresses in the app come from `build.env`. A file `.env` overrides them on your computer.

Gradle builds the bundle into the loaders, for example with `./gradlew :android:assembleDebug` in the repository's root. A debug loader gets the development build. Gradle wants the Deno version from `.dvmrc` and doesn't read `.env`, so that its builds are the same everywhere.

[AGENTS.md](AGENTS.md) has the rules for code and comments in this folder.

## Try your changes on a phone

A debug build of a loader can take the bundle from the development server, in place of the one it came with. Release builds can't.

1. Start the server with `deno run dev --lan`.
2. Link the phone to the computer with `deno run link`, as [docs/developer-tools.md](../docs/developer-tools.md#computer-link) says.
3. Run this at the prompt of `deno run link`, with the address of your computer:

    ```js
    var HOST = "http://<address>:4040";
    duskcord.discord.native.FileModule.writeFile("documents", "duskcord/loader.json", JSON.stringify({ customLoadUrl: { enabled: true, url: HOST + "/duskcord.bundle", manifestUrl: HOST + "/manifest.json" } }), "utf8");
    ```

4. Start Discord again.

**Reset Loader Config** in the recovery options brings the built-in bundle back.

## Plugins

[docs/plugins.md](../docs/plugins.md) explains how to write a plugin, and [CONTRIBUTING.md](../CONTRIBUTING.md) how to share it. The ZIP files of `deno run plugins` are what a phone installs.

## Types for plugin authors

`deno run types` writes the package `@duskcord/types` into `dist/types`. A project that depends on it names it in its TypeScript settings:

```json
{
  "compilerOptions": {
    "types": ["@duskcord/types"]
  }
}
```

Such a project doesn't bundle Duskcord's modules. Its bundler turns each import into a property of the global `duskcord`, and `@duskcord/types/modules.importmap.json` says which one:

```json
{
  "@duskcord/discord/modules/main_tabs_v2": "duskcord.discord.modules.mainTabsV2",
  "@duskcord/components/Page": {
    "global": "duskcord.components.Page",
    "interop": "default"
  }
}
```

With `"interop": "default"`, the property is the module's default export and not its namespace. An import of the whole namespace of such a module needs its own handling.

`@duskcord/types/modules.json` has the name of every module in the package. Some of them only have types. Those have no property on `duskcord`, and aren't in the import map.

### The hidden API

[lib/hidden](./lib/hidden) gives access to fields and methods that are not part of the public API. They are for debugging, and can change or go away with any release. An API that isn't ready for the public one can show up there first.

A plugin gets the hidden API if it depends on [`duskcord.api.hidden`](./src/plugins/preinit/api.hidden), and if **Developer Mode** is on in Duskcord's settings. Its types come with one more entry:

```json
{
  "compilerOptions": {
    "types": ["@duskcord/types", "@duskcord/types/hidden"]
  }
}
```

Hidden modules are not in `modules.json` or `modules.importmap.json`. They are in `modules.hidden.json` and `modules.hidden.importmap.json`, with paths under `duskcord.hidden`.
