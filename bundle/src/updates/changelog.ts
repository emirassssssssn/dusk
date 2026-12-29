import data from './changelog.json'
import type { ChangelogEntry } from './release'

/** What changed in each release, newest first. Comes with the app, so it needs no network. */
export const Changelog: readonly ChangelogEntry[] = data.releases
