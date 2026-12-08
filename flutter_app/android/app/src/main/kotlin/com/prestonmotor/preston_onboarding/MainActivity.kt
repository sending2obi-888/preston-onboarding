package com.prestonmotor.preston_onboarding

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Base64
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val CHANNEL = "com.prestonmotor.onboarding/files"
    private val REQ_PICK_FILES = 9401
    private val REQ_SAVE_FILE = 9402

    private var filesChannel: MethodChannel? = null
    private var initialDeepLink: String? = null
    private var pendingPickResult: MethodChannel.Result? = null
    private var pendingSaveResult: MethodChannel.Result? = null
    private var pendingSaveBytes: ByteArray? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (intent?.action == Intent.ACTION_VIEW && intent?.data != null) {
            initialDeepLink = intent.data.toString()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == Intent.ACTION_VIEW && intent.data != null) {
            val linkStr = intent.data.toString()
            val ch = filesChannel
            if (ch != null) {
                ch.invokeMethod("onDeepLink", linkStr)
            } else {
                initialDeepLink = linkStr
            }
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        val ch = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
        filesChannel = ch
        ch.setMethodCallHandler { call, result ->
                when (call.method) {
                    "getInitialDeepLink" -> {
                        val link = initialDeepLink
                        initialDeepLink = null
                        result.success(link)
                    }
                    "sha256Hex" -> {
                        val input = call.argument<String>("input") ?: ""
                        val digest = java.security.MessageDigest.getInstance("SHA-256")
                            .digest(input.toByteArray(Charsets.UTF_8))
                        val sb = StringBuilder(digest.size * 2)
                        for (b in digest) {
                            sb.append(String.format("%02x", b))
                        }
                        result.success(sb.toString())
                    }
                    "openExternalUrl" -> {
                        val url = call.argument<String>("url") ?: ""
                        if (url.isBlank()) {
                            result.error("INVALID_URL", "Missing URL to open.", null)
                            return@setMethodCallHandler
                        }
                        try {
                            val viewIntent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            startActivity(viewIntent)
                            result.success(true)
                        } catch (e: Exception) {
                            result.error("OPEN_URL_ERR", e.message ?: "Unable to open URL.", null)
                        }
                    }
                    "pickFiles" -> {
                        if (pendingPickResult != null) {
                            result.error("BUSY", "File picker is already active.", null)
                            return@setMethodCallHandler
                        }
                        pendingPickResult = result
                        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                        @Suppress("DEPRECATION")
                        startActivityForResult(intent, REQ_PICK_FILES)
                    }
                    "saveFile" -> {
                        if (pendingSaveResult != null) {
                            result.error("BUSY", "File save dialog is already active.", null)
                            return@setMethodCallHandler
                        }
                        val fileName = call.argument<String>("fileName") ?: "attachment"
                        val mimeType = call.argument<String>("mimeType") ?: "application/octet-stream"
                        val dataUrl = call.argument<String>("dataUrl") ?: ""
                        val commaIdx = dataUrl.indexOf(',')
                        val b64 = if (commaIdx >= 0) dataUrl.substring(commaIdx + 1) else dataUrl
                        try {
                            pendingSaveBytes = Base64.decode(b64, Base64.DEFAULT)
                            pendingSaveResult = result
                            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = mimeType
                                putExtra(Intent.EXTRA_TITLE, fileName)
                            }
                            @Suppress("DEPRECATION")
                            startActivityForResult(intent, REQ_SAVE_FILE)
                        } catch (e: Exception) {
                            pendingSaveBytes = null
                            result.error("DECODE_ERR", e.message, null)
                        }
                    }
                    else -> result.notImplemented()
                }
            }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_PICK_FILES) {
            val res = pendingPickResult
            pendingPickResult = null
            if (res == null) return
            if (resultCode != Activity.RESULT_OK || data == null) {
                res.success(emptyList<Map<String, Any>>())
                return
            }
            try {
                val uris = mutableListOf<Uri>()
                val clip = data.clipData
                if (clip != null) {
                    for (i in 0 until clip.itemCount) {
                        clip.getItemAt(i)?.uri?.let { uris.add(it) }
                    }
                } else {
                    data.data?.let { uris.add(it) }
                }

                val picked = mutableListOf<Map<String, Any>>()
                for (uri in uris) {
                    var displayName = "attached_file"
                    contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                        val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (cursor.moveToFirst() && nameIdx >= 0) {
                            displayName = cursor.getString(nameIdx) ?: displayName
                        }
                    }
                    val mimeType = contentResolver.getType(uri) ?: "application/octet-stream"
                    val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: ByteArray(0)
                    if (bytes.size > 15 * 1024 * 1024) {
                        res.error("TOO_LARGE", "File \"$displayName\" exceeds the 15 MB per-file limit.", null)
                        return
                    }
                    val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    val lower = "$displayName $mimeType".lowercase()
                    val isText = mimeType.startsWith("text/") ||
                        lower.contains("json") ||
                        lower.contains("csv") ||
                        displayName.endsWith(".txt", true) ||
                        displayName.endsWith(".md", true) ||
                        displayName.endsWith(".csv", true)
                    val textExcerpt = if (isText) {
                        try {
                            String(bytes, Charsets.UTF_8).replace("\u0000", "").trim().take(1500)
                        } catch (_: Exception) {
                            ""
                        }
                    } else ""

                    picked.add(
                        mapOf(
                            "fileName" to displayName,
                            "mimeType" to mimeType,
                            "sizeBytes" to bytes.size,
                            "dataUrl" to "data:$mimeType;base64,$b64",
                            "textExcerpt" to textExcerpt
                        )
                    )
                }
                res.success(picked)
            } catch (e: Exception) {
                res.error("READ_ERR", e.message ?: "Failed to read selected file.", null)
            }
            return
        }

        if (requestCode == REQ_SAVE_FILE) {
            val res = pendingSaveResult
            val bytes = pendingSaveBytes
            pendingSaveResult = null
            pendingSaveBytes = null
            if (res == null) return
            if (resultCode != Activity.RESULT_OK || data?.data == null || bytes == null) {
                res.success(false)
                return
            }
            try {
                contentResolver.openOutputStream(data.data!!)?.use { out ->
                    out.write(bytes)
                    out.flush()
                }
                res.success(true)
            } catch (e: Exception) {
                res.error("SAVE_ERR", e.message ?: "Failed to save file.", null)
            }
            return
        }

        super.onActivityResult(requestCode, resultCode, data)
    }
}
