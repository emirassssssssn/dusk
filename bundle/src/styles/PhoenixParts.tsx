import Hint from '@duskcord/components/Hint'
import SearchInput from '@duskcord/components/SearchInput'
import { Design } from '@duskcord/discord/design'
import { debounce } from '@duskcord/utils/callback'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { t } from './messages'
import { getPhoenixViewNames } from './phoenix'
import type { PhoenixViewName } from './phoenix'

const { Stack, TableRow, TableRowGroup, Text } = Design

/** Parts listed at a time. The search finds the others. */
const MaxShownParts = 40

const SearchDebounceTime = 150

/**
 * The named parts of Phoenix's screens, to pick one for a rule. Phoenix draws them without React, so the element
 * inspector of the other client finds none of them.
 */
export function PhoenixParts({
    onPick,
}: {
    onPick(part: PhoenixViewName): void
}) {
    const [parts, setParts] = useState<PhoenixViewName[] | null>(null)
    const [search, setSearch] = useState('')
    const debouncedSetSearch = useCallback(
        debounce(setSearch, SearchDebounceTime),
        [],
    )

    useEffect(() => {
        let isMounted = true
        getPhoenixViewNames().then(names => {
            if (isMounted) setParts(names)
        })
        return () => {
            isMounted = false
        }
    }, [])

    const found = useMemo(() => {
        const words = search.toLowerCase().split(/\s+/).filter(Boolean)
        return (parts ?? []).filter(({ name }) =>
            words.every(word => name.includes(word)),
        )
    }, [parts, search])

    return (
        <Stack spacing={8}>
            <Text variant="text-md/semibold">{t.partsTitle}</Text>
            <Hint>{t.partsHint}</Hint>
            <SearchInput clearable size="md" onChange={debouncedSetSearch} />
            {found.length > 0 && (
                <TableRowGroup>
                    {found.slice(0, MaxShownParts).map(part => (
                        <TableRow
                            key={part.name}
                            // `#` stands for an ID, which tells the user nothing
                            label={part.name.replaceAll('#', '…')}
                            subLabel={t.partKind(part.kind)}
                            onPress={() => onPick(part)}
                        />
                    ))}
                    {found.length > MaxShownParts && (
                        <TableRow
                            label={t.moreParts(found.length - MaxShownParts)}
                        />
                    )}
                </TableRowGroup>
            )}
            {parts && !found.length && <Hint>{t.noParts}</Hint>}
        </Stack>
    )
}
