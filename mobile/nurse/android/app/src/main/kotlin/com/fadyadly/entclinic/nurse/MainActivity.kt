package com.fadyadly.entclinic.nurse

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    private val versionPattern = Regex("[0-9]+\\.[0-9]+\\.[0-9]+")

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        discardInstalledApk()
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "fady_clinic/updates")
            .setMethodCallHandler { call, result ->
                try {
                    when (call.method) {
                        "updateFile" -> result.success(updateFile(call.arguments as String).path)
                        "installUpdate" -> result.success(installUpdate(call.arguments as String))
                        "allowInstallUpdates" -> {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !canInstall()) {
                                startActivity(Intent(
                                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.fromParts("package", packageName, null),
                                ))
                                result.success(true)
                            } else {
                                result.success(false)
                            }
                        }
                        else -> result.notImplemented()
                    }
                } catch (error: Exception) {
                    result.error("update_unavailable", error.localizedMessage, null)
                }
            }
    }

    private fun updateFile(version: String): File {
        require(versionPattern.matches(version))
        return File(File(cacheDir, "app-updates"), "Fady-Clinic-$version.apk")
    }

    private fun canInstall(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
        packageManager.canRequestPackageInstalls()

    @Suppress("DEPRECATION")
    private fun discardInstalledApk() {
        val installed = packageManager.getPackageInfo(packageName, 0).versionName ?: return
        if (versionPattern.matches(installed)) updateFile(installed).delete()
    }

    @Suppress("DEPRECATION")
    private fun installUpdate(version: String): String {
        val apk = updateFile(version)
        if (!apk.isFile) return "missing"
        val archive = packageManager.getPackageArchiveInfo(apk.path, 0) ?: return "invalid"
        val installed = packageManager.getPackageInfo(packageName, 0)
        if (archive.packageName != packageName || archive.versionName != version ||
            PackageInfoCompat.getLongVersionCode(archive) <= PackageInfoCompat.getLongVersionCode(installed)
        ) return "invalid"
        if (!canInstall()) return "permission"

        val uri = FileProvider.getUriForFile(this, "$packageName.updates", apk)
        // Android verifies the signing certificate when it confirms the package replacement.
        startActivity(Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        })
        return "opened"
    }
}

class ClinicUpdateProvider : FileProvider()
