export interface Storage {
    /** Whether plain text gets a preview too. */
    when: 'formatted' | 'always'
    height: 'small' | 'medium' | 'large'
}

export const Defaults: Storage = { when: 'formatted', height: 'medium' }

/** The highest the preview gets before it scrolls. */
export const Heights: Record<Storage['height'], number> = {
    small: 120,
    medium: 200,
    large: 320,
}

export const readSettings = (cache: Partial<Storage> | undefined): Storage => ({
    when: cache?.when === 'always' ? 'always' : 'formatted',
    height: cache?.height && cache.height in Heights ? cache.height : 'medium',
})
