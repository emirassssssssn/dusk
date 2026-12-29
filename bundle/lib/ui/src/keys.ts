let count = 0

/** Returns a key that no other toast, alert, sheet or notice has. */
export const uniqueKey = (kind: string) => `duskcord-${kind}-${++count}`

/** Gives the key of a plugin's own item, so two plugins can use the same key. */
export const scopedKey = (scope: string, key: string) => `${scope}:${key}`
