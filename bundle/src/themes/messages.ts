import { defineMessages, defineTranslations } from '@duskcord/utils/intl'
import tr, { descriptionsTr } from './messages.tr'

export const en = {
    noTheme: 'There is no theme in the text.',
    tooLong: 'The text is too long for a theme.',
    tooBig: (max: number) =>
        `The theme is too long. As JSON, a theme can have up to ${max} characters.`,
    notJson: 'This is not a theme. A theme is JSON text.',
    notObject: 'A theme has to be an object.',
    needsNewer: 'This theme needs a newer version of Duskcord.',
    format: (newest: number) =>
        `"format" has to be a number from 1 to ${newest}.`,
    needsFormat2: (key: string) => `"${key}" needs "format": 2.`,
    id: '"id" can only have lowercase letters, numbers, and single dashes.',
    version: '"version" has to look like "1.0.0".',
    base: (bases: string) => `"base" has to be one of ${bases}.`,
    noColors: 'The theme has no colors.',
    noColorsOrStyles: 'The theme has no colors and no styles.',
    text: (key: string) => `"${key}" has to be a text.`,
    maxLength: (key: string, maxLength: number) =>
        `"${key}" can only have up to ${maxLength} characters.`,
    paletteObject: '"palette" has to be an object.',
    seeThrough: (key: string) => `"palette.${key}" can't be see-through.`,
    object: (key: string) => `"${key}" has to be an object.`,
    colorName: (name: string, key: string) =>
        `"${name}" in "${key}" is not a color name.`,
    color: (where: string) => `"${where}" has to be a color like "#1e2030".`,
    builtInId: (id: string) =>
        `Duskcord already has a theme with the ID "${id}".`,
    tryAfterNormalStart:
        'Recovery mode shows no theme, so a theme that you added can only be chosen after a normal start.',
    updateAfterNormalStart:
        'Recovery mode shows no theme, so the theme that is on can only be updated after a normal start.',
    notActive: 'Only the theme that is on can change its settings.',
    keepFirst:
        'Keep the theme that shows, or go back to the one from before, then try again.',
    list: (key: string) => `"${key}" has to be a list.`,
    tooMany: (key: string, max: number) =>
        `"${key}" can have up to ${max} entries.`,
    settingId: (where: string) =>
        `"${where}.id" can only have lowercase letters, numbers, and dashes, and starts with a letter.`,
    sameSetting: (id: string) => `Two settings have the ID "${id}".`,
    settingColor: (where: string) => `"${where}.default" can't be see-through.`,
    settingNumber: (where: string, max: number) =>
        `"${where}" needs a "min" below its "max", a "default" between them, and a "step" above 0, all from -${max} to ${max}.`,
    settingSteps: (where: string) =>
        `"${where}.max" and "${where}.default" have to be a whole number of steps from "min", so the slider can reach them.`,
    settingUnit: (where: string, units: string) =>
        `"${where}.unit" has to be one of ${units}.`,
    settingToggle: (where: string) =>
        `"${where}.default" has to be true or false.`,
    settingDefault: (where: string) =>
        `"${where}.default" has to be the value of one of its options.`,
    settingType: (where: string) =>
        `"${where}.type" has to be color, number, toggle, or select.`,
    settingOptions: (where: string, max: number) =>
        `"${where}.options" has to be a list of 2 to ${max} options.`,
    optionValue: (where: string) =>
        `"${where}.value" can only have lowercase letters, numbers, and dashes.`,
    sameOption: (where: string, value: string) =>
        `Two options of "${where}" have the value "${value}".`,
    tags: (max: number) =>
        `"tags" has to be a list of up to ${max} words of lowercase letters, numbers, and dashes.`,
    noColorSetting: (where: string, id: string) =>
        `"${where}" uses --${id}, but the theme has no color setting with that ID.`,
}

export const t = defineMessages(en, { tr })

/** Translates the description of a theme that comes with Duskcord. */
export const translateTheme = defineTranslations({ tr: descriptionsTr })
