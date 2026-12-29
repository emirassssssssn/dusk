package app.duskcord.xposed.tweaks

import android.content.res.Resources
import app.duskcord.xposed.DuskcordConstants
import app.duskcord.xposed.hook
import app.duskcord.xposed.method
import app.duskcord.xposed.tweak

/**
 * Hooks [Resources.getIdentifier] to rewrite the package name to `com.discord` when the host app was repackaged.
 */
val fixResources by tweak {
    val hostPkg = appInfo.packageName
    if (hostPkg == DuskcordConstants.TARGET_PACKAGE) return@tweak

    Resources::class.java.method(
        "getIdentifier",
        String::class.java,
        String::class.java,
        String::class.java,
    ).hook {
        before {
            if (args[2] == hostPkg) args[2] = DuskcordConstants.TARGET_PACKAGE
        }
    }
}
