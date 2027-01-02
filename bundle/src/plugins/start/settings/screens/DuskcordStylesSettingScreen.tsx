import { styles } from '@duskcord/components/_'
import Hint from '@duskcord/components/Hint'
import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { isDefaultsOnlyBoot } from '@duskcord/plugins/_'
import { confirm, showToast } from '@duskcord/ui'
import { canShowRootLayers } from '@duskcord/ui/_'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useEffect, useRef, useState } from 'react'
import { Keyboard, Platform, ScrollView, TextInput, View } from 'react-native'
import { useStore } from 'zustand/react'
import defer * as Inspector from '~/inspector'
import { addToSheet, getExampleSheet, styleNamedViews } from '~/styles/actions'
import { useSecondsLeft } from '~/styles/countdown'
import { setStyleScope } from '~/styles/fibers'
import { askToKeep, keep, undo } from '~/styles/keep'
import { describeHook, describeSheetErrorAt } from '~/styles/labels'
import { t } from '~/styles/messages'
import { PhoenixParts } from '~/styles/PhoenixParts'
import { askPhoenixStyles, isPhoenix } from '~/styles/phoenix'
import { getStylesStatus } from '~/styles/runtime'
import { MaxRules } from '~/styles/sheet/parse'
import {
    countLeftOutRules,
    hasUnkeptStyles,
    setStyles,
    setStylesEnabled,
    stylesStore,
} from '~/styles/store'
import type { StylesStatus } from '~/styles/runtime'
import type { CompiledSheet } from '~/styles/sheet/compile'

const { Button, Stack, TableRow, TableRowGroup, TableSwitchRow, Text } = Design

/** Wait after the last key before the rules show */
const ApplyDelay = 400

/** Problems listed, past which the rest are counted */
const MaxShownProblems = 30

const Mono = Platform.select({ ios: 'Menlo', default: 'monospace' })

const useEditorStyles = Design.createStyles({
    editor: {
        minHeight: 220,
        maxHeight: 520,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Tokens.default.colors.BORDER_SUBTLE,
        backgroundColor: Tokens.default.colors.BACKGROUND_BASE_LOWER,
        color: Tokens.default.colors.TEXT_DEFAULT,
        fontFamily: Mono,
        fontSize: 13,
        lineHeight: 19,
        textAlignVertical: 'top',
    },
    placeholder: {
        color: Tokens.default.colors.TEXT_MUTED,
    },
    buttons: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
})

function countKinds(compiled: CompiledSheet) {
    let view = 0
    let message = 0
    for (const rule of compiled.rules)
        if (rule.kind === 'message') message++
        else view++
    return { view, message }
}

function useStatus(): StylesStatus {
    const [status, setStatus] = useState(getStylesStatus)
    useEffect(() => {
        let isMounted = true
        const update = async () => {
            await askPhoenixStyles()
            if (isMounted) setStatus(getStylesStatus())
        }
        update()
        const timer = setInterval(update, 1000)
        return () => {
            isMounted = false
            clearInterval(timer)
        }
    }, [])
    return status
}

/** Without the bar at the top, nothing but this page tells that the styles go with the next start. */
function useUnkeptReminder() {
    useEffect(
        () => () => {
            if (!canShowRootLayers() && hasUnkeptStyles())
                showToast({ text: t.unkeptReminder })
        },
        [],
    )
}

/** The text in the editor, which shows a little after the last key, and follows changes from elsewhere. */
function useDraft(sheet: string) {
    const [draft, setDraft] = useState(sheet)
    const sent = useRef(sheet)
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

    // Undo, the inspector or a paste changed the rules
    useEffect(() => {
        if (sheet === sent.current) return
        clearTimeout(timer.current)
        sent.current = sheet
        setDraft(sheet)
    }, [sheet])

    useEffect(() => () => clearTimeout(timer.current), [])

    const change = (text: string) => {
        setDraft(text)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => {
            sent.current = text
            setStyles({ sheet: text })
        }, ApplyDelay)
    }

    return [draft, change] as const
}

export default function DuskcordStylesSettingScreen() {
    useLanguage()
    const state = useStore(stylesStore)
    const status = useStatus()
    const [draft, change] = useDraft(state.sheet)
    const [isPicking, setPicking] = useState(false)
    const editorStyles = useEditorStyles()
    useUnkeptReminder()

    const { view, message } = countKinds(state.compiled)
    const problems = state.compiled.errors
    const isUnkept = hasUnkeptStyles(state)
    const isAsking = state.revertAt !== null
    const seconds = useSecondsLeft(state.revertAt)
    const leftOut = countLeftOutRules(state)

    async function paste() {
        const text = await Clipboard.getString()
        if (!text.trim()) return showToast({ text: t.pasteEmpty })
        addToSheet(text)
    }

    async function clear() {
        const isSure = await confirm({
            title: t.clearTitle,
            content: canShowRootLayers() ? t.clearBody : t.clearBodyNoBar,
            confirmText: t.clear,
            cancelText: t.cancel,
            isDangerous: true,
        })
        if (isSure) setStyles({ sheet: '' })
    }

    function pick() {
        Keyboard.dismiss()
        if (isPhoenix()) setPicking(!isPicking)
        else Inspector.openInspector()
    }

    return (
        <Page spacing={0}>
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.flex}>
                <Stack spacing={16} style={{ paddingBottom: 32 }}>
                    <Hint>{canShowRootLayers() ? t.intro : t.introNoBar}</Hint>
                    {isDefaultsOnlyBoot && (
                        <Text
                            color="text-feedback-warning"
                            variant="text-sm/semibold"
                        >
                            {t.recovery}
                        </Text>
                    )}
                    <TableRowGroup>
                        <TableSwitchRow
                            // Styles can't show in recovery mode, so they can only be turned off
                            disabled={isDefaultsOnlyBoot && !state.enabled}
                            label={t.enabled}
                            subLabel={t.enabledDescription}
                            value={state.enabled}
                            onValueChange={value =>
                                void setStylesEnabled(value)
                            }
                        />
                    </TableRowGroup>
                    {!isDefaultsOnlyBoot && (
                        <StatusRows status={status} enabled={state.enabled} />
                    )}
                    <Stack spacing={8}>
                        <Text variant="text-md/semibold">{t.rules}</Text>
                        <Text color="text-muted" variant="text-xs/medium">
                            {t.ruleCount(view, message)}
                        </Text>
                        <TextInput
                            accessibilityLabel={t.rules}
                            autoCapitalize="none"
                            autoComplete="off"
                            autoCorrect={false}
                            multiline
                            onChangeText={change}
                            placeholder="View { margin: 4 }"
                            placeholderTextColor={
                                editorStyles.placeholder.color
                            }
                            scrollEnabled
                            spellCheck={false}
                            style={editorStyles.editor}
                            value={draft}
                        />
                        <View style={editorStyles.buttons}>
                            <Button
                                size="sm"
                                text={t.pickPart}
                                variant="primary"
                                onPress={pick}
                            />
                            <Button
                                size="sm"
                                text={t.addExample}
                                variant="secondary"
                                onPress={() => addToSheet(getExampleSheet())}
                            />
                            <Button
                                size="sm"
                                text={t.copy}
                                variant="secondary"
                                onPress={() => {
                                    Clipboard.setString(draft)
                                    showToast({ text: t.copied })
                                }}
                            />
                            <Button
                                size="sm"
                                text={t.paste}
                                variant="secondary"
                                onPress={paste}
                            />
                            <Button
                                disabled={!draft}
                                size="sm"
                                text={t.clear}
                                variant="destructive"
                                onPress={clear}
                            />
                        </View>
                        {
                            // Without the bar at the top, the page keeps and undoes itself
                            isUnkept && !canShowRootLayers() && (
                                <Stack spacing={8}>
                                    {isAsking && (
                                        <Hint>{t.keepBody(seconds)}</Hint>
                                    )}
                                    <View style={editorStyles.buttons}>
                                        <Button
                                            size="sm"
                                            text={
                                                isAsking
                                                    ? `${t.keep} (${seconds})`
                                                    : t.keep
                                            }
                                            variant="primary"
                                            onPress={() =>
                                                void (isAsking
                                                    ? keep()
                                                    : askToKeep())
                                            }
                                        />
                                        <Button
                                            size="sm"
                                            text={t.undo}
                                            variant="secondary"
                                            onPress={undo}
                                        />
                                    </View>
                                </Stack>
                            )
                        }
                    </Stack>
                    {isPicking && (
                        <PhoenixParts
                            onPick={part => {
                                setPicking(false)
                                styleNamedViews(part)
                            }}
                        />
                    )}
                    {problems.length > 0 && (
                        <TableRowGroup title={t.problems}>
                            {problems
                                .slice(0, MaxShownProblems)
                                .map((problem, index) => (
                                    <TableRow
                                        // biome-ignore lint/suspicious/noArrayIndexKey: Problems have no ID, and the list is rebuilt whole
                                        key={index}
                                        label={describeSheetErrorAt(problem)}
                                    />
                                ))}
                            {problems.length > MaxShownProblems && (
                                <TableRow
                                    label={t.moreProblems(
                                        problems.length - MaxShownProblems,
                                    )}
                                />
                            )}
                        </TableRowGroup>
                    )}
                    {(state.theme || state.extra.length > 0) && (
                        <TableRowGroup hasIcons title={t.otherSheets}>
                            {state.theme && (
                                <TableRow
                                    icon={
                                        <TableRowAssetIcon name="PaintPaletteIcon" />
                                    }
                                    label={state.theme.name}
                                    subLabel={t.themeSheet(
                                        state.theme.compiled.rules.length,
                                        state.theme.compiled.errors.length,
                                    )}
                                />
                            )}
                            {state.extra.map(sheet => (
                                <TableRow
                                    icon={
                                        <TableRowAssetIcon name="PuzzlePieceIcon" />
                                    }
                                    key={sheet.id}
                                    label={sheet.name}
                                    subLabel={t.pluginSheet(
                                        sheet.compiled.rules.length,
                                        sheet.compiled.errors.length,
                                    )}
                                />
                            ))}
                            {leftOut > 0 && (
                                <TableRow
                                    label={t.rulesLeftOut(leftOut, MaxRules)}
                                />
                            )}
                        </TableRowGroup>
                    )}
                    <Stack spacing={6}>
                        <Text variant="text-md/semibold">{t.howTo}</Text>
                        {(status.phoenix
                            ? [
                                  t.howToPhoenix,
                                  t.howToProps,
                                  t.howToPhoenixMessages,
                                  t.howToColors,
                              ]
                            : [
                                  t.howToParts,
                                  t.howToProps,
                                  t.howToAttributes,
                                  t.howToMessages,
                                  t.howToColors,
                              ]
                        ).map(text => (
                            <Hint key={text}>{text}</Hint>
                        ))}
                    </Stack>
                </Stack>
            </ScrollView>
        </Page>
    )
}

function StatusRows({
    status,
    enabled,
}: {
    status: StylesStatus
    enabled: boolean
}) {
    const engine = status.engine
    const rows: { label: string; subLabel?: string; danger?: boolean }[] = []

    if (!enabled) rows.push({ label: t.off })

    // Phoenix has no React Native and no chat that the rules could reach. The app shows the rules there.
    const phoenix = status.phoenix
    if (phoenix) {
        const shown = phoenix.state
        const isStopped = shown?.on === false
        rows.push({
            label: isStopped ? t.phoenixStopped : t.phoenixReady,
            subLabel: t.phoenixRules(
                phoenix.taken ?? phoenix.rules,
                phoenix.leftOut,
            ),
            danger: isStopped,
        })
        if (shown?.off) rows.push({ label: t.phoenixOff, danger: true })
        else if (shown?.on && shown.rules)
            rows.push({
                label: t.phoenixParts(shown.views),
                subLabel: shown.waiting ? t.phoenixWaiting : undefined,
            })
        if (phoenix.leftOut) rows.push({ label: t.phoenixLeftOut })
        if (phoenix.messages) rows.push({ label: t.phoenixMessages })
        if (phoenix.failed) rows.push({ label: t.phoenixFailed, danger: true })

        return <StatusGroup rows={rows} />
    }

    rows.push({
        label: describeHook(status.hook, status.hookUsed),
        subLabel: engine ? t.parts(engine.made, engine.styled) : undefined,
    })
    if (
        status.hook === 'ready' &&
        engine?.styled === 0 &&
        engine.rules > 0 &&
        !status.internals
    )
        rows.push({ label: t.noInternals, danger: true })
    if (engine?.lastRebuild)
        rows.push({
            label: t.lastApply(
                engine.lastRebuild.changed,
                engine.lastRebuild.ms,
            ),
        })

    rows.push({
        label: status.chatPatched ? t.chatReady : t.chatWaiting,
        subLabel: t.chatStyled(status.chatStyled),
    })

    if (engine?.slow)
        rows.push({
            label: t.slowParts(engine.slow),
            subLabel: t.slowPartsHint,
        })

    const errors = (engine?.errors ?? 0) + status.chatErrors
    if (errors)
        rows.push({
            label: engine?.stopped ? t.stopped : t.errors(errors),
            subLabel: engine?.lastError,
            danger: true,
        })

    return <StatusGroup rows={rows} />
}

function StatusGroup({
    rows,
}: {
    rows: { label: string; subLabel?: string; danger?: boolean }[]
}) {
    return (
        <TableRowGroup title={t.status}>
            {rows.map(row => (
                <TableRow
                    key={row.label}
                    label={row.label}
                    subLabel={row.subLabel}
                    variant={row.danger ? 'danger' : undefined}
                />
            ))}
        </TableRowGroup>
    )
}

// The page stays readable whatever the rules do to other parts
setStyleScope(DuskcordStylesSettingScreen, 'exclude')
