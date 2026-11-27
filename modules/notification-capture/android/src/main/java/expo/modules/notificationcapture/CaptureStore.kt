package expo.modules.notificationcapture

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Small on-phone queue shared by the listener service (writes, even while the app is closed)
 * and the JS side (drains). Only notifications from allowed apps keep their text; for other apps
 * only the app's name and time are remembered, and only when the text looks like money ("RM 12.50").
 */
object CaptureStore {
  const val TEST_TAG = "moneyrecord-test"
  private const val PREFS = "moneyrecord_notification_capture"
  private const val KEY_ALLOWED = "allowed"
  private const val KEY_QUEUE = "queue"
  private const val KEY_SEEN = "seen"
  private const val KEY_RECENT = "recent"
  private const val KEY_CONNECTED = "connected_at"
  private const val KEY_LAST = "last_caught_at"
  private const val KEY_DISCONNECTED = "disconnected_at"
  private const val KEY_HEARD = "last_heard_at"
  private const val MAX_QUEUE = 300
  private const val DEDUPE_MS = 120_000L
  private val money = Regex("(?i)\\b(RM|MYR)\\s?\\d")

  @Volatile
  private var heardSaved = 0L

  private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /**
   * Any notification from any app reached the listener. Saved at most once a minute. If this is recent but a bank
   * alert is missing, the listener works and the bank's text or app choice is the problem; if it is old, Android
   * stopped the listener.
   */
  fun heard(c: Context, at: Long) {
    if (at - heardSaved < 60_000L) return
    heardSaved = at
    prefs(c).edit().putLong(KEY_HEARD, at).apply()
  }

  fun lastHeardAt(c: Context): Long = prefs(c).getLong(KEY_HEARD, 0L)

  @Synchronized
  fun setAllowed(c: Context, packages: List<String>) {
    prefs(c).edit().putString(KEY_ALLOWED, JSONArray(packages).toString()).apply()
  }

  @Synchronized
  fun reset(c: Context) {
    check(prefs(c).edit().clear().commit()) { "Could not clear notification capture data" }
  }

  @Synchronized
  fun allowed(c: Context): Set<String> {
    val arr = JSONArray(prefs(c).getString(KEY_ALLOWED, "[]"))
    return (0 until arr.length()).map { arr.getString(it) }.toSet()
  }

  fun markConnected(c: Context) {
    prefs(c).edit().putLong(KEY_CONNECTED, System.currentTimeMillis()).remove(KEY_DISCONNECTED).apply()
  }

  fun markDisconnected(c: Context) {
    prefs(c).edit().putLong(KEY_DISCONNECTED, System.currentTimeMillis()).apply()
  }

  /** 0 while the listener is connected; otherwise when Android last unbound it. */
  fun disconnectedAt(c: Context): Long = prefs(c).getLong(KEY_DISCONNECTED, 0L)

  /** Returns true when it was added to the queue (the app should read it). */
  @Synchronized
  fun record(c: Context, pkg: String, notifKey: String, label: String, title: String?, text: String, postedAt: Long, isTest: Boolean): Boolean {
    val body = listOfNotNull(title, text).joinToString(" ")
    var queued = false
    if (isTest || pkg in allowed(c)) run {
      // The same notification re-posted with the same text within 2 minutes = an update of one payment.
      // A different notification with the same text is kept (two equal payments); the Review queue flags look-alikes.
      // The setup test is never skipped, so "Send a test" works every time, not only once per 2 minutes.
      // (A notification read again when the listener reconnects has the same post time, so it is skipped here too.)
      val recent = JSONObject(prefs(c).getString(KEY_RECENT, "{}"))
      val key = "$notifKey|${title ?: ""}|$text"
      val last = recent.optLong(key, 0L)
      if (!isTest && last != 0L && postedAt - last < DEDUPE_MS) return@run
      recent.put(key, postedAt)
      val stale = mutableListOf<String>()
      val keys = recent.keys()
      while (keys.hasNext()) {
        val k = keys.next()
        if (postedAt - recent.optLong(k, 0L) > DEDUPE_MS * 5) stale.add(k)
      }
      stale.forEach { recent.remove(it) }

      val queue = JSONArray(prefs(c).getString(KEY_QUEUE, "[]"))
      queue.put(
        JSONObject()
          .put("id", UUID.randomUUID().toString())
          .put("package", pkg)
          .put("label", label)
          .put("title", title ?: "")
          .put("text", text)
          .put("postedAt", postedAt)
          .put("test", isTest),
      )
      val trimmed = if (queue.length() > MAX_QUEUE) {
        val out = JSONArray()
        for (i in (queue.length() - MAX_QUEUE) until queue.length()) out.put(queue.get(i))
        out
      } else queue
      val lastCaught = maxOf(prefs(c).getLong(KEY_LAST, 0L), postedAt)
      prefs(c).edit().putString(KEY_QUEUE, trimmed.toString()).putString(KEY_RECENT, recent.toString()).putLong(KEY_LAST, lastCaught).apply()
      queued = true
    }
    // Remember every app that posts money-looking alerts (name + time only), so the setup screen can offer it.
    if (!isTest && money.containsMatchIn(body)) {
      val seen = JSONObject(prefs(c).getString(KEY_SEEN, "{}"))
      val before = seen.optJSONObject(pkg)?.optLong("at", 0L) ?: 0L
      seen.put(pkg, JSONObject().put("label", label).put("at", maxOf(before, postedAt)))
      prefs(c).edit().putString(KEY_SEEN, seen.toString()).apply()
    }
    return queued
  }

  /**
   * Returns everything queued (oldest first) without removing it. The JS side calls [ack] for each one once it is
   * in the database, so an error or the app closing part-way loses nothing: the rest are read next time.
   */
  @Synchronized
  fun peek(c: Context): String {
    val queue = JSONArray(prefs(c).getString(KEY_QUEUE, "[]"))
    // Items queued by an older build have no id yet: give them one so they can be acked.
    var changed = false
    for (i in 0 until queue.length()) {
      val o = queue.optJSONObject(i) ?: continue
      if (!o.has("id")) {
        o.put("id", UUID.randomUUID().toString())
        changed = true
      }
    }
    val out = queue.toString()
    if (changed) prefs(c).edit().putString(KEY_QUEUE, out).apply()
    return out
  }

  /** Removes these items (they are saved now). Items queued since the [peek] stay. */
  @Synchronized
  fun ack(c: Context, ids: List<String>) {
    if (ids.isEmpty()) return
    val done = ids.toHashSet()
    val queue = JSONArray(prefs(c).getString(KEY_QUEUE, "[]"))
    val keep = JSONArray()
    for (i in 0 until queue.length()) {
      val o = queue.optJSONObject(i)
      if (o != null && o.optString("id") in done) continue
      keep.put(queue.get(i))
    }
    prefs(c).edit().putString(KEY_QUEUE, keep.toString()).apply()
  }

  /** Returns everything queued and empties the queue (used when deleting all data). */
  @Synchronized
  fun drain(c: Context): String {
    val q = prefs(c).getString(KEY_QUEUE, "[]") ?: "[]"
    prefs(c).edit().putString(KEY_QUEUE, "[]").apply()
    return q
  }

  @Synchronized
  fun seen(c: Context): String = prefs(c).getString(KEY_SEEN, "{}") ?: "{}"

  fun connectedAt(c: Context): Long = prefs(c).getLong(KEY_CONNECTED, 0L)

  fun lastCaughtAt(c: Context): Long = prefs(c).getLong(KEY_LAST, 0L)
}
