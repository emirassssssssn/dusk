import { t } from './messages'
import { getMessageProperties, getViewProperties } from './sheet/properties'
import type { FabricHookState } from './fabric'
import type { SheetError, SheetErrorCode } from './sheet/parse'
import type { Expectation } from './sheet/properties'

/** What a property takes, in words. */
export function describeExpectation(expectation: Expectation): string {
    switch (expectation.kind) {
        case 'color':
            return t.takesColor
        case 'length':
        case 'box':
            return (
                (expectation.kind === 'box' ? t.takesBox : t.takesLength) +
                (expectation.percent ? t.orPercent : '') +
                (expectation.auto ? t.orAuto : '') +
                (expectation.negative ? '' : t.noNegative)
            )
        case 'number': {
            const { min, max, integer } = expectation
            const range =
                min !== undefined && max !== undefined
                    ? t.between(min, max)
                    : min !== undefined
                      ? t.atLeast(min)
                      : max !== undefined
                        ? t.atMost(max)
                        : ''
            return t.takesNumber + (integer ? t.wholeNumber : '') + range
        }
        case 'opacity':
            return t.takesOpacity
        case 'keywords':
            return t.takesKeywords(expectation.words.join(', '))
        case 'corners':
            return t.takesCorners
        case 'border':
            return t.takesBorder
        case 'transform':
            return t.takesTransform
        case 'font-family':
            return t.takesFontFamily
        case 'font-weight':
            return t.takesFontWeight
        case 'ratio':
            return t.takesRatio
    }
}

function findExpectation(property: string): Expectation | undefined {
    const views = getViewProperties()
    if (Object.hasOwn(views, property)) return views[property]!.expects
    const messages = getMessageProperties()
    if (Object.hasOwn(messages, property)) return messages[property]!.expects
}

const ErrorTexts: Record<SheetErrorCode, (args: readonly string[]) => string> =
    {
        'too-long': ([max = '']) => t.tooLong(max),
        'too-many-rules': ([max = '']) => t.tooManyRules(max),
        unreadable: () => t.unreadable,
        unexpected: ([text = '']) => t.unexpected(text),
        'open-block': () => t.openBlock,
        'open-string': () => t.openString,
        'open-comment': () => t.openComment,
        'at-rule': ([name = '']) => t.atRule(name),
        'no-block': () => t.noBlock,
        'empty-selector': () => t.emptySelector,
        'bad-selector': ([text = '']) => t.badSelector(text),
        'too-complex': ([max = '']) => t.tooComplex(max),
        'bad-attribute': ([text = '']) => t.badAttribute(text),
        'bad-declaration': ([text = '']) => t.badDeclaration(text),
        'no-colon': ([name = '']) => t.noColon(name),
        'empty-value': ([property = '']) => t.emptyValue(property),
        'bad-value': ([property = '', value = '']) => {
            const text = t.badValue(property, value)
            const expectation = findExpectation(property)
            return expectation
                ? t.takes(text, describeExpectation(expectation))
                : text
        },
        'unknown-property': ([property = '', suggestion]) => {
            const text = t.unknownProperty(property)
            return suggestion ? t.didYouMean(text, suggestion) : text
        },
        'unknown-pseudo': ([name = '']) => t.unknownPseudo(name),
        'message-selector': ([selector = '']) => t.messageSelector(selector),
        'message-property': ([property = '']) => t.messageProperty(property),
        'view-property': ([property = '']) => t.viewProperty(property),
        'theme-only': ([what = '']) => t.themeOnly(what),
        'unknown-variable': ([name = '']) => t.unknownVariable(name),
        'bad-condition': ([text = '']) => t.badCondition(text),
        'too-deep': ([max = '']) => t.tooDeep(max),
    }

/** A problem in the rules, in words, without its place. */
export function describeSheetError(error: SheetError): string {
    return ErrorTexts[error.code](error.args)
}

/** A problem in the rules, in words, with its line and column. */
export function describeSheetErrorAt(error: SheetError): string {
    return t.problemAt(
        error.at.line,
        error.at.column,
        describeSheetError(error),
    )
}

const HookTexts: Record<FabricHookState, () => string> = {
    ready: () => t.hookReady,
    waiting: () => t.hookWaiting,
    missing: () => t.hookMissing,
    failed: () => t.hookFailed,
    off: () => t.hookOff,
}

/** Whether rules for parts can work, in words. */
export function describeHook(state: FabricHookState, isUsed: boolean): string {
    if (state === 'ready' && !isUsed) return t.hookUnused
    return HookTexts[state]()
}
