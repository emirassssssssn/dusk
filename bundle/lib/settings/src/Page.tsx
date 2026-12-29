import ErrorBoundary from '@duskcord/components/ErrorBoundary'
import Hint from '@duskcord/components/Hint'
import NumberSlider from '@duskcord/components/NumberSlider'
import Pages from '@duskcord/components/Pages'
import Screen from '@duskcord/components/Screen'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import TextField from '@duskcord/components/TextField'
import { Design } from '@duskcord/discord/design'
import { confirm, getIconAssetId, getIconComponent } from '@duskcord/ui'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import { canChooseFiles, chooseFile } from './choose'
import { formatFileSize } from './file'
import { releaseChosenFile } from './files'
import { checkListItem, layoutOf, stepNumber } from './layout'
import { t } from './messages'
import { coerceValue, textOf } from './schema'
import type { PageNavigation } from '@duskcord/components/Pages'
import type { UiIcon } from '@duskcord/ui'
import type { ReactNode } from 'react'
import type { ChosenFile } from './file'
import type { PartItem, RowItem, SettingsBlock } from './layout'
import type {
    ColorField,
    FileField,
    ListField,
    MultiSelectField,
    SelectField,
    SettingsSchema,
    SettingsValues,
    TextField as TextFieldItem,
} from './schema'
import type { SettingsStore } from './store'

export interface SettingsPageProps<S extends SettingsSchema = SettingsSchema> {
    schema: S
    settings: SettingsStore<SettingsValues<S>>
    /** Leaves out the button that puts every setting back to its default. */
    hasNoReset?: boolean
}

type Store = SettingsStore<any>
type Values = Record<string, any>

/**
 * Draws the settings page of a schema. Every change is saved right away.
 *
 * Pages inside the schema open above the first one, and the back button of the phone closes them.
 */
export default function SettingsPage<S extends SettingsSchema>({
    schema,
    settings,
    hasNoReset,
}: SettingsPageProps<S>) {
    return (
        <Pages>
            {nav => (
                <SchemaPage
                    items={schema}
                    settings={settings}
                    nav={nav}
                    hasReset={!hasNoReset}
                />
            )}
        </Pages>
    )
}

function SchemaPage({
    items,
    settings,
    nav,
    title,
    hasReset,
}: {
    items: SettingsSchema
    settings: Store
    nav: PageNavigation
    title?: string
    hasReset?: boolean
}) {
    // Draws again with the texts of a new language
    useLanguage()
    const values: Values = settings.useAll()

    const reset = async () => {
        const isSure = await confirm({
            title: t.resetAllTitle,
            content: t.resetAllDescription,
            confirmText: t.reset,
            cancelText: t.cancel,
            isDangerous: true,
        })
        if (isSure) settings.reset()
    }

    return (
        <Screen title={title} nav={title ? nav : undefined}>
            {layoutOf(items, values).map(block => (
                <Block
                    key={block.key}
                    block={block}
                    settings={settings}
                    values={values}
                    nav={nav}
                />
            ))}
            {hasReset && (
                <Design.Button
                    text={t.resetAll}
                    variant="secondary"
                    onPress={reset}
                />
            )}
        </Screen>
    )
}

function Block({
    block,
    settings,
    values,
    nav,
}: {
    block: SettingsBlock
    settings: Store
    values: Values
    nav: PageNavigation
}) {
    if (block.type === 'heading')
        return (
            <View style={gapSmall}>
                {!!block.title && (
                    <Design.Text
                        accessibilityRole="header"
                        color="text-strong"
                        variant="heading-md/semibold"
                    >
                        {block.title}
                    </Design.Text>
                )}
                {!!block.description && <Hint>{block.description}</Hint>}
            </View>
        )

    if (block.type === 'part')
        return (
            <ErrorBoundary>
                <Part
                    id={block.key}
                    item={block.item}
                    settings={settings}
                    values={values}
                />
            </ErrorBoundary>
        )

    return (
        <Design.TableRowGroup
            title={block.title}
            description={block.description}
            hasIcons={block.rows.some(
                ([, item]) => 'icon' in item && item.icon,
            )}
        >
            {block.rows.map(([id, item]) =>
                renderRow(id, item, settings, values, nav),
            )}
        </Design.TableRowGroup>
    )
}

function renderIcon(icon: UiIcon | undefined, isDanger?: boolean) {
    const IconComponent = getIconComponent(icon)
    const source = IconComponent ? undefined : getIconAssetId(icon)
    if (!IconComponent && source === undefined) return

    return (
        <Design.TableRow.Icon
            IconComponent={IconComponent}
            source={source}
            variant={isDanger ? 'danger' : 'default'}
        />
    )
}

// Rows are made by a plain function: Discord's group reads its children to round the first and last row
function renderRow(
    id: string,
    item: RowItem,
    settings: Store,
    values: Values,
    nav: PageNavigation,
): ReactNode {
    const label = textOf(item.kind === 'page' ? item.title : item.label)!
    const subLabel = textOf(item.description)
    const isDisabled =
        'isDisabled' in item && item.isDisabled?.(values) === true

    switch (item.kind) {
        case 'toggle':
            return (
                <Design.TableSwitchRow
                    key={id}
                    label={label}
                    subLabel={subLabel}
                    icon={renderIcon(item.icon)}
                    disabled={isDisabled}
                    value={values[id] === true}
                    onValueChange={value => settings.set(id, value)}
                />
            )

        case 'number': {
            const value: number = values[id]
            const step = item.step ?? 1
            const move = (by: number) =>
                settings.set(id, stepNumber(value, by, item.min, item.max))

            return (
                <Design.TableRow
                    key={id}
                    label={label}
                    subLabel={subLabel}
                    disabled={isDisabled}
                    trailing={
                        <View style={stepper}>
                            <Design.Button
                                accessibilityLabel={t.decrease}
                                disabled={
                                    isDisabled ||
                                    (item.min !== undefined &&
                                        value <= item.min)
                                }
                                onPress={() => move(-step)}
                                size="sm"
                                text="-"
                                variant="secondary"
                            />
                            <Design.Text
                                color="text-default"
                                style={stepperValue}
                                variant="text-md/semibold"
                            >
                                {(item.format ?? String)(value)}
                            </Design.Text>
                            <Design.Button
                                accessibilityLabel={t.increase}
                                disabled={
                                    isDisabled ||
                                    (item.max !== undefined &&
                                        value >= item.max)
                                }
                                onPress={() => move(step)}
                                size="sm"
                                text="+"
                                variant="secondary"
                            />
                        </View>
                    }
                />
            )
        }

        case 'button':
            return (
                <Design.TableRow
                    key={id}
                    label={label}
                    subLabel={subLabel}
                    icon={renderIcon(item.icon, item.variant === 'danger')}
                    variant={item.variant}
                    disabled={isDisabled}
                    onPress={() => item.onPress(settings)}
                />
            )

        case 'page':
            return (
                <Design.TableRow
                    key={id}
                    arrow
                    label={label}
                    subLabel={subLabel}
                    icon={renderIcon(item.icon)}
                    onPress={() =>
                        nav.open(next => (
                            <SchemaPage
                                items={item.items}
                                settings={settings}
                                nav={next}
                                title={label}
                            />
                        ))
                    }
                />
            )

        case 'select': {
            const chosen = item.options.find(
                option => option.value === values[id],
            )

            return (
                <Design.TableRow
                    key={id}
                    arrow
                    label={label}
                    subLabel={subLabel}
                    disabled={isDisabled}
                    trailing={
                        <Design.TableRow.TrailingText
                            text={textOf(chosen?.label) ?? ''}
                        />
                    }
                    onPress={() =>
                        nav.open(next => (
                            <Screen title={label} nav={next}>
                                <SelectPart
                                    id={id}
                                    item={item}
                                    settings={settings}
                                    hasNoTitle
                                />
                            </Screen>
                        ))
                    }
                />
            )
        }
    }
}

function Part({
    id,
    item,
    settings,
    values,
}: {
    id: string
    item: PartItem
    settings: Store
    values: Values
}) {
    const isDisabled =
        'isDisabled' in item && item.isDisabled?.(values) === true

    switch (item.kind) {
        case 'note':
            return <Hint>{textOf(item.text)}</Hint>

        case 'custom':
            return item.render(settings)

        case 'text':
            return (
                <TextPart
                    id={id}
                    item={item}
                    settings={settings}
                    isDisabled={isDisabled}
                />
            )

        case 'slider':
            return (
                <View style={gapSmall}>
                    <NumberSlider
                        label={textOf(item.label)!}
                        value={values[id]}
                        min={item.min}
                        max={item.max}
                        step={item.step}
                        format={item.format}
                        isDisabled={isDisabled}
                        onChange={value => {
                            const fixed = coerceValue(item, value)
                            if (fixed !== undefined) settings.set(id, fixed)
                        }}
                    />
                    {!!item.description && (
                        <Hint>{textOf(item.description)}</Hint>
                    )}
                </View>
            )

        case 'select':
            return <SelectPart id={id} item={item} settings={settings} />

        case 'multiSelect':
            return (
                <MultiSelectPart
                    id={id}
                    item={item}
                    settings={settings}
                    isDisabled={isDisabled}
                />
            )

        case 'color':
            return (
                <ColorPart
                    id={id}
                    item={item}
                    settings={settings}
                    isDisabled={isDisabled}
                />
            )

        case 'list':
            return (
                <ListPart
                    id={id}
                    item={item}
                    settings={settings}
                    isDisabled={isDisabled}
                />
            )

        case 'file':
            return (
                <FilePart
                    id={id}
                    item={item}
                    settings={settings}
                    isDisabled={isDisabled}
                />
            )
    }
}

interface PartProps<Item> {
    id: string
    item: Item
    settings: Store
    isDisabled?: boolean
}

function TextPart({
    id,
    item,
    settings,
    isDisabled,
}: PartProps<TextFieldItem>) {
    const value: string = settings.use(id)
    const [problem, setProblem] = useState<string>()

    return (
        <TextField
            label={textOf(item.label)}
            description={textOf(item.description)}
            placeholder={textOf(item.placeholder)}
            maxLength={item.maxLength}
            isSecret={item.isSecret}
            isMultiline={item.isMultiline}
            isDisabled={isDisabled}
            error={problem}
            value={value}
            onChange={text => {
                // A text with a problem stays in the field, and the saved one stays as it was
                const found = item.validate?.(text) || undefined
                setProblem(found)
                if (!found) settings.set(id, text)
            }}
        />
    )
}

function SelectPart({
    id,
    item,
    settings,
    hasNoTitle,
}: PartProps<SelectField> & { hasNoTitle?: boolean }) {
    const value = settings.use(id)

    return (
        <View style={gapSmall}>
            <Design.TableRadioGroup
                title={hasNoTitle ? undefined : textOf(item.label)}
                hasIcons={item.options.some(option => option.icon)}
                value={value}
                onChange={(next: string | number) => settings.set(id, next)}
            >
                {item.options.map(option => (
                    <Design.TableRadioRow
                        key={option.value}
                        label={textOf(option.label)!}
                        subLabel={textOf(option.description)}
                        icon={renderIcon(option.icon)}
                        value={option.value}
                    />
                ))}
            </Design.TableRadioGroup>
            {!!item.description && <Hint>{textOf(item.description)}</Hint>}
        </View>
    )
}

function MultiSelectPart({
    id,
    item,
    settings,
    isDisabled,
}: PartProps<MultiSelectField>) {
    const chosen: (string | number)[] = settings.use(id)

    const toggle = (value: string | number) =>
        settings.set(
            id,
            chosen.includes(value)
                ? chosen.filter(other => other !== value)
                : [...chosen, value],
        )

    return (
        <View style={gapSmall}>
            <Design.TableRowGroup
                title={textOf(item.label)}
                hasIcons={item.options.some(option => option.icon)}
            >
                {item.options.map(option => (
                    <Design.TableCheckboxRow
                        key={option.value}
                        label={textOf(option.label)!}
                        subLabel={textOf(option.description)}
                        icon={renderIcon(option.icon)}
                        disabled={isDisabled}
                        checked={chosen.includes(option.value)}
                        value={String(option.value)}
                        onPress={() => toggle(option.value)}
                    />
                ))}
            </Design.TableRowGroup>
            {!!item.description && <Hint>{textOf(item.description)}</Hint>}
        </View>
    )
}

function ColorPart({ id, item, settings, isDisabled }: PartProps<ColorField>) {
    const value: string = settings.use(id)
    const [problem, setProblem] = useState<string>()

    return (
        <View style={[gapMedium, isDisabled && disabled]}>
            <View style={colorHeader}>
                <View style={[swatch, { backgroundColor: value }]} />
                <View style={flex}>
                    <Design.Text color="text-default" variant="text-md/medium">
                        {textOf(item.label)}
                    </Design.Text>
                    {!!item.description && (
                        <Hint>{textOf(item.description)}</Hint>
                    )}
                </View>
            </View>
            {!!item.presets?.length && (
                <View style={presets}>
                    {item.presets.map(color => (
                        <Pressable
                            key={color}
                            accessibilityLabel={color}
                            accessibilityRole="button"
                            onPress={() => {
                                setProblem(undefined)
                                const fixed = coerceValue(item, color)
                                if (fixed !== undefined) settings.set(id, fixed)
                            }}
                            style={[
                                swatch,
                                { backgroundColor: color },
                                color.toLowerCase() === value && swatchChosen,
                            ]}
                        />
                    ))}
                </View>
            )}
            <TextField
                maxLength={9}
                placeholder="#5865f2"
                error={problem}
                value={value}
                onChange={text => {
                    const fixed = coerceValue(item, text.trim())
                    setProblem(fixed === undefined ? t.colorInvalid : undefined)
                    if (fixed !== undefined) settings.set(id, fixed)
                }}
            />
        </View>
    )
}

function ListPart({ id, item, settings, isDisabled }: PartProps<ListField>) {
    const items: string[] = settings.use(id)
    const [draft, setDraft] = useState('')
    const [problem, setProblem] = useState<string>()

    const add = () => {
        const [entry] = (coerceValue(item, [draft]) as string[]) ?? []
        if (!entry) return

        const found = checkListItem(item, items, entry, {
            full: t.listFull,
            hasItem: t.listHasItem,
        })
        setProblem(found)
        if (found) return

        settings.set(id, [...items, entry])
        setDraft('')
    }

    return (
        <View style={[gapMedium, isDisabled && disabled]}>
            <Design.TableRowGroup
                title={textOf(item.label)}
                description={textOf(item.description)}
            >
                {items.length ? (
                    items.map(entry => (
                        <Design.TableRow
                            key={entry}
                            label={entry}
                            trailing={
                                <Pressable
                                    accessibilityLabel={t.remove}
                                    accessibilityRole="button"
                                    hitSlop={12}
                                    onPress={() =>
                                        settings.set(
                                            id,
                                            items.filter(
                                                other => other !== entry,
                                            ),
                                        )
                                    }
                                >
                                    <TableRowAssetIcon
                                        name="TrashIcon"
                                        variant="danger"
                                    />
                                </Pressable>
                            }
                        />
                    ))
                ) : (
                    <Design.TableRow label={t.listEmpty} disabled />
                )}
            </Design.TableRowGroup>
            <TextField
                placeholder={textOf(item.placeholder)}
                maxLength={item.maxLength}
                error={problem}
                value={draft}
                onChange={text => {
                    setDraft(text)
                    if (problem) setProblem(undefined)
                }}
            />
            <Design.Button
                disabled={!draft.trim()}
                onPress={add}
                text={t.add}
                variant="secondary"
            />
        </View>
    )
}

function FilePart({ id, item, settings, isDisabled }: PartProps<FileField>) {
    const file: ChosenFile | null = settings.use(id)
    const [problem, setProblem] = useState<string>()
    const [isChoosing, setIsChoosing] = useState(false)
    const canChoose = canChooseFiles()

    const choose = async () => {
        setProblem(undefined)
        setIsChoosing(true)
        try {
            const result = await chooseFile(item, settings.fileDirectory)
            if (result.kind === 'problem') setProblem(result.text)
            if (result.kind !== 'file') return

            try {
                settings.set(id, result.file)
            } catch {
                // A copy that no setting holds would stay for good
                releaseChosenFile(result.file, settings.fileDirectory)
                setProblem(t.fileNotCopied)
            }
        } finally {
            setIsChoosing(false)
        }
    }

    const size = file && formatFileSize(file.size, t.decimalMark)

    return (
        <View style={[gapMedium, isDisabled && disabled]}>
            <Design.TableRowGroup
                title={textOf(item.label)}
                description={textOf(item.description)}
            >
                {file ? (
                    <Design.TableRow
                        label={file.name}
                        subLabel={file.type ? `${size}, ${file.type}` : size}
                        icon={renderIcon('FileIcon')}
                        trailing={
                            <Pressable
                                accessibilityLabel={t.fileRemove}
                                accessibilityRole="button"
                                disabled={isDisabled || isChoosing}
                                hitSlop={12}
                                onPress={() => {
                                    setProblem(undefined)
                                    settings.set(id, null)
                                }}
                            >
                                <TableRowAssetIcon
                                    name="TrashIcon"
                                    variant="danger"
                                />
                            </Pressable>
                        }
                    />
                ) : (
                    <Design.TableRow
                        label={t.fileNone}
                        icon={renderIcon('FileIcon')}
                        disabled
                    />
                )}
            </Design.TableRowGroup>
            {/* React Native's Image can't draw SVG */}
            {file?.type.startsWith('image/') &&
                file.type !== 'image/svg+xml' && (
                    <Image
                        accessibilityIgnoresInvertColors
                        resizeMode="contain"
                        source={{ uri: file.uri }}
                        style={preview}
                    />
                )}
            {!!problem && (
                <Design.Text
                    color="text-feedback-critical"
                    variant="text-sm/medium"
                >
                    {problem}
                </Design.Text>
            )}
            {canChoose ? (
                <Design.Button
                    disabled={isDisabled || isChoosing}
                    onPress={choose}
                    text={
                        isChoosing
                            ? t.fileWaiting
                            : file
                              ? t.fileChooseOther
                              : t.fileChoose
                    }
                    variant="secondary"
                />
            ) : (
                <Hint>{t.fileNoChooser}</Hint>
            )}
        </View>
    )
}

const flex = { flex: 1 } as const
const disabled = { opacity: 0.5, pointerEvents: 'none' } as const
const gapSmall = { gap: 8 } as const
const gapMedium = { gap: 12 } as const
const stepper = { flexDirection: 'row', alignItems: 'center', gap: 8 } as const
const stepperValue = { minWidth: 36, textAlign: 'center' } as const
const colorHeader = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
} as const
const presets = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const
const swatch = {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(128, 128, 128, 0.4)',
} as const
const swatchChosen = { borderWidth: 3, borderColor: '#ffffff' } as const
const preview = { width: '100%', height: 160, borderRadius: 12 } as const
