/**
 * Installs the hook on React Native's calls that make parts as Duskcord loads, before Discord's first module.
 *
 * Without rules the hook only passes the calls on. The engine starts later, at the start stage. Recovery mode takes
 * the hook away at the preinit stage, in `./preinit`.
 */

import { installFabricHook } from './fabric'

try {
    installFabricHook()
} catch {}
