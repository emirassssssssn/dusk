import { getConstants } from '@duskcord/modules/native/fs'

/** Where the preferences are saved on the phone. A crash at the start reads the file here, before they load. */
export const getPreferencesPath = () =>
    `${getConstants().files}/duskcord/preferences.json`
