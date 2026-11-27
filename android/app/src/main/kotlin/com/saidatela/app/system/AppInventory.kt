package net.ramadasnet.saidatela.system

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import java.security.MessageDigest
import net.ramadasnet.saidatela.data.model.InstalledApp
import net.ramadasnet.saidatela.domain.PolicyInput

/** Builds the list of user visible apps for PUT /api/device/apps. */
class AppInventory(private val context: Context) {

    /**
     * Every app with a launcher entry, preinstalled system apps included (Chrome, YouTube, OEM apps...), plus the OS
     * Settings and app stores when installed. Saidatela itself and the home launchers are left out.
     */
    fun collect(): List<InstalledApp> {
        val pm = context.packageManager
        val launcherIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val resolved = pm.queryIntentActivities(launcherIntent, 0)
        val excluded = launcherPackages() + context.packageName

        val apps = linkedMapOf<String, InstalledApp>()
        for (info in resolved) {
            val appInfo = info.activityInfo?.applicationInfo ?: continue
            val pkg = appInfo.packageName
            if (pkg in excluded || apps.containsKey(pkg)) continue
            apps[pkg] = InstalledApp(appId = pkg, name = appInfo.loadLabel(pm).toString(), version = versionOf(pm, pkg))
        }

        // Settings and stores may not expose a launcher activity that resolves for us; add them explicitly.
        for (pkg in PolicyInput.DEFAULT_SETTINGS_PACKAGES + PolicyInput.DEFAULT_STORE_PACKAGES) {
            if (apps.containsKey(pkg)) continue
            val appInfo = try {
                pm.getApplicationInfo(pkg, 0)
            } catch (ignored: PackageManager.NameNotFoundException) {
                continue
            }
            apps[pkg] = InstalledApp(appId = pkg, name = appInfo.loadLabel(pm).toString(), version = versionOf(pm, pkg))
        }

        return apps.values.sortedBy { it.name.lowercase() }
    }

    /** Stable signature of an inventory (package ids and versions) to detect changes between syncs. */
    fun signature(apps: List<InstalledApp>): String {
        val digest = MessageDigest.getInstance("SHA-256")
        apps.sortedBy { it.appId }.forEach { digest.update("${it.appId}@${it.version}\n".toByteArray()) }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    /** Version name of a package or null. */
    private fun versionOf(pm: PackageManager, pkg: String): String? = try {
        pm.getPackageInfo(pkg, 0).versionName
    } catch (ignored: Exception) {
        null
    }

    /** User visible name of a package, or the package name when it cannot be resolved. */
    fun label(pkg: String): String = try {
        context.packageManager.getApplicationInfo(pkg, 0).loadLabel(context.packageManager).toString()
    } catch (ignored: Exception) {
        pkg
    }

    /** Package of the current default launcher, used to exempt the home screen from blocking and counting. */
    fun launcherPackages(): Set<String> {
        val pm = context.packageManager
        val homeIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val result = mutableSetOf<String>()
        pm.resolveActivity(homeIntent, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName?.let { result.add(it) }
        pm.queryIntentActivities(homeIntent, 0).forEach { info -> info.activityInfo?.packageName?.let { result.add(it) } }
        return result
    }
}
