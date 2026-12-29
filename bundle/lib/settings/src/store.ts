// Values of a settings schema: read, change, listen, save. Hooks come from `init.ts`, as React binds late.
import { isChosenFile } from './file'
import {
    coerceValue,
    getDefaults,
    getFields,
    isSameValue,
    readValues,
} from './schema'
import type { ChosenFile } from './file'
import type { SettingsSchema, SettingsValues, ValueField } from './schema'

/** Where the values are kept between runs of the app. */
export interface SettingsBackend {
    /** Reads what was saved. Anything that is no object counts as nothing saved. */
    load(): Promise<unknown>
    /** Saves the values that differ from their defaults. */
    save(values: Record<string, unknown>): unknown
    /**
     * Folder for the copies of files that the user chooses for file settings, so that they go with the rest of the
     * owner's data. Without one, a copy stays where the file chooser made it.
     */
    files?: string
    /** Deletes the copy of a file that no setting holds anymore, such as with `releaseChosenFile`. */
    release?(file: ChosenFile): unknown
}

export type SettingsListener<V> = (
    values: V,
    changed: readonly (keyof V)[],
) => void

export interface SettingsStore<V extends object> {
    /** Whether the saved values were read. Every value is its default before that. */
    readonly isLoaded: boolean
    /** Folder that copies of chosen files move to, from the backend. */
    readonly fileDirectory: string | undefined
    /** Resolves after the saved values were read, also if that failed. */
    whenLoaded(): Promise<void>
    get<K extends keyof V>(key: K): V[K]
    /** Every value. The same object until a value changes. */
    getAll(): V
    /**
     * Changes a value and saves it.
     * @throws For a key without a setting, or a value that the setting can't hold.
     */
    set<K extends keyof V>(key: K, value: V[K]): void
    /** Changes several values at once. Listeners hear of them together. */
    setAll(values: Partial<V>): void
    /** Puts one value, or every value without a key, back to its default. */
    reset(key?: keyof V): void
    /** Runs the listener after every change, with the keys that changed. */
    subscribe(listener: SettingsListener<V>): () => void
    /** Runs the listener after every change of one value. */
    onChange<K extends keyof V>(
        key: K,
        listener: (value: V[K], values: V) => void,
    ): () => void
    /** Hook: the value, drawn again after it changes. */
    use<K extends keyof V>(key: K): V[K]
    /** Hook: every value, drawn again after any of them changes. */
    useAll(): V
    /** Saves now what still waits to be saved. */
    flush(): void
}

export interface SettingsHooks {
    useValue(store: SettingsStore<any>, key: PropertyKey): unknown
    useValues(store: SettingsStore<any>): object
}

let hooks: SettingsHooks | undefined

/** Gives the stores their hooks, once React is there. */
export function setSettingsHooks(given: SettingsHooks) {
    hooks = given
}

function getHooks() {
    if (!hooks)
        throw new Error(
            'Settings hooks need React, which is there from the init stage on',
        )
    return hooks
}

/** Changes that follow each other, such as from a slider, save once after this long. */
export const SaveDelayMs = 200

/**
 * Makes the store of a schema's values.
 *
 * @param backend Where the values are kept. Without one they last until the app closes.
 */
export function createSettingsStore<const S extends SettingsSchema>(
    schema: S,
    backend?: SettingsBackend,
): SettingsStore<SettingsValues<S>> {
    type V = SettingsValues<S>
    type Values = Record<string, unknown>

    const fields = getFields(schema)
    const defaults = getDefaults(fields)

    let values: Values = getDefaults(fields)
    let isLoaded = !backend
    /** Keys changed before the saved values came. Those keep their new value. */
    const early = new Set<string>()
    const listeners = new Set<SettingsListener<V>>()
    let saveTimer: ReturnType<typeof setTimeout> | undefined
    const fileKeys = [...fields]
        .filter(([, field]) => field.kind === 'file')
        .map(([key]) => key)

    function fieldOf(key: PropertyKey): ValueField {
        const field = typeof key === 'string' ? fields.get(key) : undefined
        if (!field) throw new Error(`No setting has the key "${String(key)}"`)
        return field
    }

    function emit(changed: string[]) {
        for (const listener of [...listeners])
            try {
                listener(values as V, changed as (keyof V)[])
            } catch {}
    }

    function save() {
        saveTimer = undefined
        if (!backend) return

        // A save before the read would take the place of everything that was saved
        if (!isLoaded) return void loading.then(save)

        const changed: Values = {}
        for (const key of fields.keys())
            if (!isSameValue(values[key], defaults[key]))
                changed[key] = values[key]

        try {
            Promise.resolve(backend.save(changed)).catch(() => {})
        } catch {}
    }

    /** Lets go of the copies of files that the values held before and that no setting holds now. */
    function releaseFiles(before: Values, after: Values) {
        if (!fileKeys.length || !backend?.release) return

        const held = new Set<string>()
        for (const key of fileKeys) {
            const file = after[key]
            if (isChosenFile(file)) held.add(file.uri)
        }

        for (const key of fileKeys) {
            const file = before[key]
            if (!isChosenFile(file) || held.has(file.uri)) continue
            // Once, also where two settings held the same copy
            held.add(file.uri)
            try {
                Promise.resolve(backend.release(file)).catch(() => {})
            } catch {}
        }
    }

    function scheduleSave() {
        if (!backend || saveTimer !== undefined) return
        saveTimer = setTimeout(save, SaveDelayMs)
    }

    /** Takes over new values of some keys. Returns the keys that changed. */
    function apply(next: Values) {
        const changed = Object.keys(next).filter(
            key => !isSameValue(values[key], next[key]),
        )
        if (!changed.length) return changed

        values = { ...values }
        for (const key of changed) values[key] = next[key]
        return changed
    }

    function change(next: Values) {
        const before = values
        const changed = apply(next)
        if (!changed.length) return

        if (!isLoaded) for (const key of changed) early.add(key)
        scheduleSave()
        releaseFiles(before, values)
        emit(changed)
    }

    function coerce(key: PropertyKey, value: unknown) {
        const coerced = coerceValue(fieldOf(key), value)
        if (coerced === undefined)
            throw new TypeError(
                `The setting "${String(key)}" can't hold the value ${JSON.stringify(value)}`,
            )
        return coerced
    }

    const loading: Promise<void> = backend
        ? Promise.resolve()
              .then(() => backend.load())
              .then(
                  saved => {
                      const next = readValues(fields, saved)
                      // Saved values that the user changed before they came
                      const replaced: Values = {}
                      for (const key of early) {
                          replaced[key] = next[key]
                          delete next[key]
                      }
                      isLoaded = true

                      const changed = apply(next)
                      releaseFiles(replaced, values)
                      if (changed.length) emit(changed)
                  },
                  () => {
                      isLoaded = true
                  },
              )
        : Promise.resolve()

    const store: SettingsStore<V> = {
        get isLoaded() {
            return isLoaded
        },
        fileDirectory: backend?.files,
        whenLoaded: () => loading,
        get(key) {
            fieldOf(key)
            return values[key as string] as V[typeof key]
        },
        getAll: () => values as V,
        set(key, value) {
            change({ [key]: coerce(key, value) })
        },
        setAll(given) {
            const next: Values = {}
            for (const [key, value] of Object.entries(given))
                next[key] = coerce(key, value)
            change(next)
        },
        reset(key) {
            if (key === undefined) return change(getDefaults(fields))

            fieldOf(key)
            const name = key as string
            change({ [name]: getDefaults(fields)[name] })
        },
        subscribe(listener) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
        onChange(key, listener) {
            fieldOf(key)
            return store.subscribe((all, changed) => {
                if (changed.includes(key)) listener(all[key], all)
            })
        },
        use: key => getHooks().useValue(store, key) as V[typeof key],
        useAll: () => getHooks().useValues(store) as V,
        flush() {
            if (saveTimer === undefined) return
            clearTimeout(saveTimer)
            save()
        },
    }

    return store
}
