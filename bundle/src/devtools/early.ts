/**
 * Installs the stand-in for the hook of React DevTools as Duskcord loads, before Discord's first module, as React's
 * renderer looks for the hook only while its module loads. See `./hook`.
 */

import { installHook } from './hook'

try {
    installHook()
} catch {}
