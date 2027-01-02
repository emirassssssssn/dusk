import { describe } from '../env/console'
import { hostLog, hostNow, LogLevel } from '../host'
import { esModule } from '../metro/table'
import { callAppLater } from '../native/app'
import { choose } from './menu-rows'
import { patchable } from './spot'
import {
    below,
    decide,
    hide,
    listen,
    nameOf,
    press,
    screensOn,
    watch,
} from './views'

/**
 * What the menu of a message does, for plugins.
 *
 * In the other client a press in the menu of a message runs Discord's `longPressMessageOptionHandler`, and deleting
 * asks the user first, through `AlertActionCreators.show`. A plugin patches these two: Quick Delete answers the
 * question itself. Phoenix asks from its core. So while a plugin has a patch on one of the two, Phoenix's question
 * comes hidden and waits a moment. Duskcord runs the two functions here, with the patches, as Discord's menu would.
 * What reaches the function behind the patches decides: the question shows, or Duskcord presses its button.
 */

/** Phoenix names its question after the message that it is about. */
const QuestionPrefix = 'alert-scroll:delete-message-'
/** The buttons of a question of Phoenix. The one that does it comes first. */
const ActionPrefix = 'alert-action:'
const DeleteRow = 'message.actions.delete'

/** How long the question waits hidden for the scripts. After that it shows by itself. */
const HoldMs = 1500
/** Only a question that follows a press on Delete in the menu is the menu's. */
const FromMenuMs = 2000
const ActionDepth = 8
/**
 * How long Phoenix has to take its question away after Duskcord pressed its button. A question that is still there
 * shows, as a window that nobody sees takes every touch. The app does the same a little later, see `Hides.kt`.
 */
const PressedMs = 2500

/** Discord's name for the title of the question, in every language. */
const DeleteTitleKey = 'MWMcg7'
const DeleteTitle = 'Delete Message'

interface Question {
    id: number
    name: string
    /** Whether the scripts said what happens with it. */
    decided: boolean
}

/** What the other client's alerts take, as far as plugins use it. */
interface Alert {
    title?: unknown
    body?: unknown
    confirmText?: unknown
    cancelText?: unknown
    onConfirm?: () => unknown
    onCancel?: () => unknown
}

type Handler = (options: object) => unknown
type Show = (alert: Alert) => unknown

const questions = new Map<number, Question>()
const byAlert = new WeakMap<object, Question>()

/** The question that the handler runs for right now. */
let running: Question | undefined
let deletePressedAt = Number.NEGATIVE_INFINITY

function warn(text: string) {
    hostLog(LogLevel.Warn, text)
}

/** Phoenix's own question shows, as without a plugin. */
function showQuestion(question: Question) {
    if (question.decided) return

    question.decided = true
    decide(question.id, true)
}

/** Presses the button of Phoenix's question that deletes. The question stays hidden until Phoenix takes it away. */
function confirm(question: Question) {
    if (question.decided || nameOf(question.id) !== question.name) return

    const action = below(question.id, ActionDepth).find(view =>
        view.name?.startsWith(ActionPrefix),
    )
    if (action?.name && press(action.id, action.name)) {
        question.decided = true
        decide(question.id, false)
        setTimeout(() => {
            if (questions.get(question.id) !== question) return

            warn(
                'Phoenix kept its question about deleting a message after Duskcord pressed its button, so the question shows',
            )
            decide(question.id, true)
        }, PressedMs)
        return
    }

    warn(
        "Duskcord found no button in Phoenix's question about deleting a message, so the question shows",
    )
    showQuestion(question)
}

/** An alert that is no question of Phoenix, as when a plugin asks something itself. Android shows it as a dialog. */
function showPlain(alert: Alert) {
    const text = (value: unknown) => (typeof value === 'string' ? value : '')
    const buttons = [
        { text: text(alert.confirmText) || 'OK', style: 'default' },
    ]
    if (text(alert.cancelText))
        buttons.push({ text: text(alert.cancelText), style: 'default' })

    callAppLater<number>(
        'alert',
        text(alert.title),
        text(alert.body),
        buttons,
        true,
    ).then(chosen => {
        try {
            if (chosen === 0) alert.onConfirm?.()
            else alert.onCancel?.()
        } catch (error) {
            hostLog(
                LogLevel.Error,
                `A button of an alert failed: ${describe(error)}`,
            )
        }
    })
}

/** Discord's own function, behind every patch: the question of Phoenix shows. */
const showOriginal: Show = alert => {
    const question =
        (alert && typeof alert === 'object' && byAlert.get(alert)) || running
    if (question) showQuestion(question)
    else if (alert && typeof alert === 'object') showPlain(alert)
}

/** Discord's own function, behind every patch: deleting asks first. */
const handleOriginal: Handler = () => {
    const question = running
    if (!question) return

    const alert: Alert = {
        title: DeleteTitle,
        body: 'Are you sure you want to delete this message?',
        confirmText: 'Delete',
        cancelText: 'Cancel',
        onConfirm: () => confirm(question),
        onCancel() {},
    }
    byAlert.set(alert, question)
    // Through the export, as a patch puts its own function there
    Alerts.show(alert)
}

let handle: Handler = handleOriginal
let show: Show = showOriginal

const patched = () => handle !== handleOriginal || show !== showOriginal

const owner = {}
let stopListening: (() => void) | undefined

/** The question only waits hidden while a plugin looks at it. Without one, Phoenix asks as always. */
function settle() {
    if (!screensOn()) return

    const on = patched()
    hide(
        owner,
        on
            ? [
                  {
                      name: `${QuestionPrefix}*`,
                      reach: 'window',
                      holdMs: HoldMs,
                  },
              ]
            : [],
    )

    if (on)
        stopListening ??= listen(
            [{ kind: 'press', names: [DeleteRow] }],
            () => {
                deletePressedAt = hostNow()
            },
        )
    else {
        stopListening?.()
        stopListening = undefined
    }
}

/** The default export of `actions/native/AlertActionCreators.tsx`: the alerts of before Discord's new design. */
const Alerts = Object.defineProperties(
    {
        close() {},
    },
    {
        show: patchable(
            () => show,
            next => {
                show = typeof next === 'function' ? next : showOriginal
                settle()
            },
        ),
    },
) as { show: Show; close(): void }

export const AlertsModule = esModule({ default: Alerts })

/** `modules/messages/native/long_press/LongPressMessageActionSheetUtils.tsx` */
export const MenuUtilsModule = esModule(
    Object.defineProperties(
        {
            /** Puts the text of the message into the message box, to change it. */
            handleEdit(message: { id: string }) {
                choose(message.id, 'edit')
            },
        },
        {
            longPressMessageOptionHandler: patchable(
                () => handle,
                next => {
                    handle = typeof next === 'function' ? next : handleOriginal
                    settle()
                },
            ),
        },
    ) as {
        longPressMessageOptionHandler: Handler
        handleEdit(message: { id: string }): void
    },
)

/**
 * Discord's texts, as far as plugins ask for one: a text by Discord's name for it, and `intl.string`, which makes
 * the text of it.
 */
export const TextsModule = esModule({
    intl: {
        string: (text: unknown) => (typeof text === 'string' ? text : ''),
        formatToPlainString: (text: unknown) =>
            typeof text === 'string' ? text : '',
    },
    t: { [DeleteTitleKey]: DeleteTitle } as Record<string, unknown>,
    international: {},
})

/** Phoenix asks whether to delete a message, hidden. The scripts get it as Discord's menu would hand it to them. */
function asked(id: number, name: string) {
    if (!patched()) return

    const question: Question = { id, name, decided: false }
    questions.set(id, question)

    if (hostNow() - deletePressedAt > FromMenuMs) {
        showQuestion(question)
        return
    }
    deletePressedAt = Number.NEGATIVE_INFINITY

    running = question
    try {
        MenuUtilsModule.longPressMessageOptionHandler({
            message: { id: name.slice(QuestionPrefix.length) },
        })
    } catch (error) {
        hostLog(
            LogLevel.Error,
            `A patch failed on the menu of a message, so Phoenix asks as always: ${describe(error)}`,
        )
        showQuestion(question)
    } finally {
        running = undefined
    }
    // A patch that answers later has until the question shows by itself
}

let started = false

/** Follows Phoenix's question about deleting a message. Does nothing if scripts can't change Phoenix's screens. */
export function startMenu() {
    if (started || !screensOn()) return
    started = true

    const forget = () => questions.clear()
    watch({
        names: [`${QuestionPrefix}*`],
        changed(id, name, came) {
            if (came) asked(id, name)
            else questions.delete(id)
        },
        reset: forget,
        stopped: forget,
    })
    settle()
}
