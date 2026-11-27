package expo.modules.notificationcapture

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

/**
 * PDF receipts shared from bank apps: turn the first pages into JPEGs so the normal receipt scan can read them.
 * Uses Android's built-in PdfRenderer (no extra library).
 */
class PdfPagesModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  private fun open(uri: String): ParcelFileDescriptor? {
    return if (uri.startsWith("content://")) {
      context.contentResolver.openFileDescriptor(Uri.parse(uri), "r")
    } else {
      ParcelFileDescriptor.open(File(Uri.parse(uri).path ?: uri), ParcelFileDescriptor.MODE_READ_ONLY)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PdfPages")

    /** Renders up to `maxPages` pages, about 1600 px wide. Returns file:// URIs of the JPEGs. */
    AsyncFunction("render") { uri: String, maxPages: Int ->
      val fd = open(uri) ?: throw Exception("Couldn't open the PDF.")
      val out = mutableListOf<String>()
      fd.use { pfd ->
        PdfRenderer(pfd).use { pdf ->
          val n = minOf(pdf.pageCount, maxOf(1, maxPages))
          for (i in 0 until n) {
            pdf.openPage(i).use { page ->
              val scale = 1600f / page.width.coerceAtLeast(1)
              val w = (page.width * scale).toInt().coerceIn(1, 2400)
              val h = (page.height * scale).toInt().coerceIn(1, 4000)
              val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
              bmp.eraseColor(Color.WHITE) // PDFs are transparent by default
              page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              val file = File(context.cacheDir, "pdf-${System.currentTimeMillis()}-$i.jpg")
              FileOutputStream(file).use { bmp.compress(Bitmap.CompressFormat.JPEG, 90, it) }
              bmp.recycle()
              out.add(Uri.fromFile(file).toString())
            }
          }
        }
      }
      out
    }
  }
}
