import { beforeEach, describe, expect, it, vi } from 'vitest'

const lists = { aliases: '', sizes: '' }

vi.mock('../../host', () => ({
    hostBridge: () => JSON.stringify({ result: lists }),
}))

async function finder(aliases: string[], sizes: string[] = []) {
    lists.aliases = aliases.join('\n')
    lists.sizes = sizes.join('\n')
    vi.resetModules()
    return (await import('../drawables')).findDrawable
}

// Made-up lines in the form of Discord's list: the drawable, then the path of the image in small letters
const Logo =
    'drawable img_logo_discord images_native_premium_logos_img_logo_discord'
const Tab = 'drawable rn_settings_discord_tab images_native_main_tabs_discord'
const Copy =
    'drawable ic_mana_copy design_components_icon_native_redesign_generated_images_copyicon'

describe('findDrawable', () => {
    beforeEach(() => {
        lists.aliases = ''
        lists.sizes = ''
    })

    it('finds an image by its name in the other client', async () => {
        const find = await finder([Copy], ['ic_mana_copy 24 24'])

        expect(find('CopyIcon')).toEqual({
            uri: 'res://ic_mana_copy',
            width: 24,
            height: 24,
        })
        expect(find('ic_mana_copy')?.uri).toBe('res://ic_mana_copy')
        expect(find('NoSuchIcon')).toBeUndefined()
    })

    it('takes the logo of the tab bar for Discord, not a wordmark that ends the same way', async () => {
        const find = await finder(
            [Logo, Tab],
            ['rn_settings_discord_tab 24 24'],
        )

        expect(find('Discord')).toEqual({
            uri: 'res://rn_settings_discord_tab',
            width: 24,
            height: 24,
        })
        // The wordmark is still found by its own name
        expect(find('img_logo_discord')?.uri).toBe('res://img_logo_discord')
    })

    it('falls back to the list where a Discord lacks the corrected drawable', async () => {
        const find = await finder([Logo])

        expect(find('Discord')?.uri).toBe('res://img_logo_discord')
    })
})
