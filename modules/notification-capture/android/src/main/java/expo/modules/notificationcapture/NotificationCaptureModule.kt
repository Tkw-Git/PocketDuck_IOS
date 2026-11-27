package expo.modules.notificationcapture

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.service.notification.NotificationListenerService
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

class NotificationCaptureModule : Module() {
  companion object {
    @Volatile
    private var current: WeakReference<NotificationCaptureModule>? = null

    /** Called by the listener after it queues something; does nothing when the app isn't running. */
    fun emitCaptured() {
      try {
        current?.get()?.sendEvent("onCaptured", Bundle.EMPTY)
      } catch (_: Throwable) {
      }
    }

    /**
     * Make Android connect the listener again. requestRebind() alone only undoes requestUnbind(): after the phone
     * kills PocketDuck in the background it does nothing, and alerts are missed until access is turned off and on.
     * Switching the listener service off and on makes Android bind it again (Money2Time does the same).
     */
    fun reconnect(c: Context): Boolean {
      if (!NotificationManagerCompat.getEnabledListenerPackages(c).contains(c.packageName)) return false
      val cn = ComponentName(c, CaptureService::class.java)
      if (!CaptureService.isConnected()) {
        try {
          val pm = c.packageManager
          pm.setComponentEnabledSetting(cn, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
          pm.setComponentEnabledSetting(cn, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
        } catch (_: Throwable) {
        }
      }
      if (Build.VERSION.SDK_INT >= 24) {
        try {
          NotificationListenerService.requestRebind(cn)
        } catch (_: Throwable) {
        }
      }
      return true
    }
  }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  private fun open(intent: Intent) {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  /** Installed from an APK (not the Play Store)? Android 13+ then blocks "Notification access" until allowed. */
  private fun sideloaded(): Boolean {
    return try {
      val installer = if (Build.VERSION.SDK_INT >= 30) {
        context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName
      } else {
        @Suppress("DEPRECATION")
        context.packageManager.getInstallerPackageName(context.packageName)
      }
      installer != "com.android.vending"
    } catch (_: Throwable) {
      true
    }
  }

  override fun definition() = ModuleDefinition {
    Name("NotificationCapture")

    /** Something new is in the queue (sent while the app is running). */
    Events("onCaptured")

    OnCreate {
      current = WeakReference(this@NotificationCaptureModule)
    }

    OnDestroy {
      if (current?.get() === this@NotificationCaptureModule) current = null
    }

    /** Everything the setup checklist needs in one call. */
    Function("getAccessState") {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      mapOf(
        "granted" to NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName),
        "sdk" to Build.VERSION.SDK_INT,
        "manufacturer" to Build.MANUFACTURER,
        "restrictedLikely" to (Build.VERSION.SDK_INT >= 33 && sideloaded()),
        "batteryUnrestricted" to pm.isIgnoringBatteryOptimizations(context.packageName),
        "canPostNotifications" to NotificationManagerCompat.from(context).areNotificationsEnabled(),
        "connectedAt" to CaptureStore.connectedAt(context).toDouble(),
        "lastCaughtAt" to CaptureStore.lastCaughtAt(context).toDouble(),
        "disconnectedAt" to CaptureStore.disconnectedAt(context).toDouble(),
        // Live: is Android delivering notifications to PocketDuck right now?
        "connected" to CaptureService.isConnected(),
        "lastHeardAt" to CaptureStore.lastHeardAt(context).toDouble(),
      )
    }

    Function("hasAccess") {
      NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)
    }

    /** Android's Notification access list. */
    Function("openAccessSettings") {
      open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }

    /** PocketDuck's App info page (⋮ → Allow restricted settings lives here on Android 13+). */
    Function("openAppInfo") {
      open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
    }

    /** Battery optimisation list, so the phone doesn't stop the listener (Xiaomi, Oppo, Vivo, Samsung). */
    Function("openBatterySettings") {
      try {
        open(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
      } catch (_: Throwable) {
        open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
      }
    }

    /** The phone stopped PocketDuck, or an app update left the listener disconnected: connect it again. */
    Function("requestRebind") {
      reconnect(context)
    }

    /** Posts a fake payment notification; the listener must catch it (proves the whole chain works). */
    Function("postTestAlert") {
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val channel = "moneyrecord-test"
      if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(channel) == null) {
        nm.createNotificationChannel(NotificationChannel(channel, "Setup test", NotificationManager.IMPORTANCE_DEFAULT))
      }
      val n = NotificationCompat.Builder(context, channel)
        .setSmallIcon(context.applicationInfo.icon)
        .setContentTitle("PocketDuck test")
        .setContentText("You have paid RM1.00 to Test Shop.")
        .setAutoCancel(true)
        .build()
      try {
        // A new id each time: re-using one id makes it an "update" of the old test, which some phones don't pass on.
        val nmc = NotificationManagerCompat.from(context)
        nmc.cancel(CaptureStore.TEST_TAG, 1) // the fixed id older builds used
        nmc.notify(CaptureStore.TEST_TAG, (System.currentTimeMillis() % 1_000_000_000L).toInt() + 2, n)
        true
      } catch (_: SecurityException) {
        false
      }
    }

    Function("setAllowedPackages") { packages: List<String> ->
      CaptureStore.setAllowed(context, packages)
    }

    Function("reset") {
      CaptureStore.reset(context)
    }

    /** JSON array of {package,label,title,text,postedAt,test}; the queue is emptied. */
    Function("drain") {
      CaptureStore.drain(context)
    }

    /** JSON array of {id,package,label,title,text,postedAt,test}; the queue is kept until each id is acked. */
    Function("peek") {
      CaptureStore.peek(context)
    }

    /** Removes the given ids from the queue (they are in the database now). */
    Function("ack") { ids: List<String> ->
      CaptureStore.ack(context, ids)
    }

    /** JSON object {package: {label, at}} of apps that posted money-looking notifications. */
    Function("seenPackages") {
      CaptureStore.seen(context)
    }

    /** The installed app's name, or null when it isn't installed (or Android hides it). */
    Function("appLabel") { pkg: String ->
      try {
        val pm = context.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
      } catch (_: PackageManager.NameNotFoundException) {
        null
      }
    }
  }
}
