package expo.modules.notificationcapture

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.Bundle
import android.os.Parcelable
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.lang.ref.WeakReference
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class CaptureService : NotificationListenerService() {
  companion object {
    /** How far back to look in the notification shade when the listener (re)connects. */
    private const val CATCH_UP_MS = 7L * 24 * 60 * 60 * 1000

    /**
     * Set while Android has the listener connected in this process. It is gone after the phone kills PocketDuck, even
     * though the saved "connected at" time is still there, so this is the only reliable "is it listening now?" check.
     */
    @Volatile
    private var live: WeakReference<CaptureService>? = null

    fun isConnected(): Boolean = live?.get() != null

    /** One background thread: reading and saving never block the app's UI thread, and stay in arrival order. */
    internal val worker: ExecutorService = Executors.newSingleThreadExecutor()
  }

  override fun onListenerConnected() {
    live = WeakReference(this)
    val ctx = applicationContext
    worker.execute {
      try {
        CaptureStore.markConnected(ctx)
        catchUp(ctx)
      } catch (_: Throwable) {
      }
    }
  }

  /** Android (or an OEM battery saver) can unbind the listener at any time; ask to be bound again right away. */
  override fun onListenerDisconnected() {
    if (live?.get() === this) live = null
    CaptureStore.markDisconnected(applicationContext)
    if (Build.VERSION.SDK_INT >= 24) {
      try {
        requestRebind(ComponentName(applicationContext, CaptureService::class.java))
      } catch (_: Throwable) {
      }
    }
  }

  override fun onDestroy() {
    if (live?.get() === this) live = null
    super.onDestroy()
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    val n = sbn ?: return
    val ctx = applicationContext
    val now = System.currentTimeMillis()
    worker.execute {
      try {
        CaptureStore.heard(ctx, now)
        handle(ctx, n)
      } catch (_: Throwable) {
        // Never crash the listener: Android would stop binding it.
      }
    }
  }

  /**
   * Bank alerts that arrived while the listener was down (the phone stopped PocketDuck in the background) are usually
   * still in the notification shade. Read them now. Ones already read are skipped here or by the app's own log.
   */
  private fun catchUp(ctx: Context) {
    val active = try {
      activeNotifications
    } catch (_: Throwable) {
      null
    } ?: return
    val since = System.currentTimeMillis() - CATCH_UP_MS
    active.filter { it.postTime >= since }.sortedBy { it.postTime }.forEach {
      try {
        handle(ctx, it)
      } catch (_: Throwable) {
      }
    }
  }

  private fun handle(ctx: Context, n: StatusBarNotification) {
    val own = n.packageName == ctx.packageName
    // Our own notifications are ignored, except the "Send a test" one from the setup checklist.
    if (own && n.tag != CaptureStore.TEST_TAG) return
    val notification = n.notification ?: return
    // Group summaries repeat their children ("3 new messages"); ongoing ones are progress bars, music, etc.
    if (!own && (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0 || n.isOngoing)) return
    val extras = notification.extras ?: return

    val title = cs(extras, Notification.EXTRA_TITLE) ?: cs(extras, Notification.EXTRA_TITLE_BIG)
    val parts = linkedSetOf<String>()
    listOf(Notification.EXTRA_BIG_TEXT, Notification.EXTRA_TEXT, Notification.EXTRA_SUB_TEXT, Notification.EXTRA_SUMMARY_TEXT, Notification.EXTRA_INFO_TEXT)
      .mapNotNull { cs(extras, it) }
      .forEach { parts.add(it) }
    // Inbox style: one line per message (some banks put each alert on a line).
    extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.take(10)?.mapNotNull { it?.toString()?.trim()?.ifEmpty { null } }?.forEach { parts.add(it) }
    // Messaging style.
    messages(extras).take(3).forEach { parts.add(it) }
    // A big text usually already contains the short text; keep the longest version only.
    val text = parts.filter { p -> parts.none { other -> other != p && other.contains(p) } }.joinToString("\n")
    if (title.isNullOrBlank() && text.isBlank()) return

    val label = if (own) "PocketDuck test" else labelFor(ctx, extras, n.packageName)
    if (CaptureStore.record(ctx, n.packageName, n.key, label, title, text, n.postTime, own)) {
      // PocketDuck is open: tell it to read the queue now instead of on the next app switch.
      NotificationCaptureModule.emitCaptured()
    }
  }

  private fun cs(b: Bundle, key: String): String? = b.getCharSequence(key)?.toString()?.trim()?.ifEmpty { null }

  @Suppress("DEPRECATION")
  private fun messages(b: Bundle): List<String> {
    val arr: Array<Parcelable>? = try {
      if (Build.VERSION.SDK_INT >= 33) b.getParcelableArray(Notification.EXTRA_MESSAGES, Parcelable::class.java) else b.getParcelableArray(Notification.EXTRA_MESSAGES)
    } catch (_: Throwable) {
      null
    }
    return arr?.mapNotNull { (it as? Bundle)?.getCharSequence("text")?.toString()?.trim()?.ifEmpty { null } } ?: emptyList()
  }

  /** The posting app's name, taken from the notification itself (works even when Android hides the package). */
  @Suppress("DEPRECATION")
  private fun labelFor(ctx: Context, extras: Bundle, pkg: String): String {
    val info: ApplicationInfo? = try {
      if (Build.VERSION.SDK_INT >= 33) extras.getParcelable("android.appInfo", ApplicationInfo::class.java) else extras.getParcelable("android.appInfo")
    } catch (_: Throwable) {
      null
    }
    val pm = ctx.packageManager
    return try {
      (info ?: pm.getApplicationInfo(pkg, 0)).loadLabel(pm).toString()
    } catch (_: Throwable) {
      pkg
    }
  }
}
