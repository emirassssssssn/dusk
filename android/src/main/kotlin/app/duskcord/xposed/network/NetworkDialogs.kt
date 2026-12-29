package app.duskcord.xposed.network

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.DialogInterface
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import app.duskcord.reloadApp
import app.duskcord.xposed.intl.LoaderTexts
import app.duskcord.xposed.network.engine.Consent

/** Native dialogs, as the engine matters most when nobody can log in to see the settings. */
internal object NetworkDialogs {
    private const val REFRESH_MS = 1_000L
    private const val SHOWN_LOG_ENTRIES = 40

    /** Asks whether the engine may help. [onAnswer] isn't called if the dialog goes away without an answer. */
    fun askConsent(activity: Activity, onAnswer: (granted: Boolean) -> Unit): AlertDialog {
        val texts = LoaderTexts.current

        return AlertDialog.Builder(activity)
            .setTitle(texts.blockedTitle)
            .setMessage(texts.blockedMessage)
            .setCancelable(false)
            .setPositiveButton(texts.turnOn) { _, _ -> onAnswer(true) }
            .setNegativeButton(texts.notNow) { _, _ -> onAnswer(false) }
            .show()
    }

    fun askRestart(activity: Activity) {
        val texts = LoaderTexts.current

        AlertDialog.Builder(activity)
            .setTitle(texts.foundWay)
            .setMessage(texts.restartMessage)
            .setPositiveButton(texts.restart) { _, _ -> reloadApp() }
            .setNegativeButton(texts.later, null)
            .show()
    }

    fun showDiagnostics(context: Context, controller: NetworkController) {
        val engine = controller.engine
        val texts = LoaderTexts.current
        fun needsConsent() = engine.report().consent != Consent.GRANTED
        fun action() = if (needsConsent()) texts.turnOn else texts.checkAgain

        // The log goes back for days, which is for whoever gets the copy.
        // The report stays in English, as it is copied for developers.
        fun text() = engine.report(logLimit = SHOWN_LOG_ENTRIES).toText()

        val dialog = AlertDialog.Builder(context)
            .setTitle(texts.networkDiagnostics)
            .setMessage(text())
            .setPositiveButton(action(), null)
            .setNeutralButton(android.R.string.copy, null)
            .setNegativeButton(texts.close, null)
            .show()

        // Set here rather than on the builder, so they don't close the dialog.
        val button = dialog.getButton(DialogInterface.BUTTON_POSITIVE)
        button.setOnClickListener { if (needsConsent()) controller.turnOn() else engine.recheck() }
        dialog.getButton(DialogInterface.BUTTON_NEUTRAL).setOnClickListener {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            clipboard.setPrimaryClip(ClipData.newPlainText("Network Diagnostics", engine.report().toText()))
            Toast.makeText(context, texts.copied, Toast.LENGTH_SHORT).show()
        }

        val handler = Handler(Looper.getMainLooper())
        val refresh = object : Runnable {
            override fun run() {
                if ((context as? Activity)?.isDestroyed == true) return
                dialog.setMessage(text())
                button.text = action()
                handler.postDelayed(this, REFRESH_MS)
            }
        }
        handler.postDelayed(refresh, REFRESH_MS)
        dialog.setOnDismissListener { handler.removeCallbacks(refresh) }
    }
}
