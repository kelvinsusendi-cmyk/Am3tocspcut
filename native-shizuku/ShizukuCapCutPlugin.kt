package id.amkecapcut.studio

import android.content.ComponentName
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.IBinder
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import rikka.shizuku.Shizuku
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@CapacitorPlugin(name = "ShizukuCapCut")
class ShizukuCapCutPlugin : Plugin() {

    private val candidatePackages = listOf(
        "com.lemon.lvoverseas",
        "com.lemon.lv",
        "com.lemon.lvoverseas.lite"
    )

    private val defaultDraftRoot =
        "/storage/emulated/0/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft"

    private var fileService: IShizukuFileService? = null
    private var pendingPermissionCall: PluginCall? = null
    private val permissionRequestCode = 9001

    private val permissionListener = Shizuku.OnRequestPermissionResultListener { requestCode, grantResult ->
        if (requestCode == permissionRequestCode) {
            val granted = grantResult == PackageManager.PERMISSION_GRANTED
            pendingPermissionCall?.resolve(JSObject().put("granted", granted))
            pendingPermissionCall = null
        }
    }

    override fun load() {
        super.load()
        Shizuku.addRequestPermissionResultListener(permissionListener)
    }

    override fun handleOnDestroy() {
        Shizuku.removeRequestPermissionResultListener(permissionListener)
        super.handleOnDestroy()
    }

    private fun isShizukuRunning(): Boolean {
        return try {
            Shizuku.pingBinder()
        } catch (_: Exception) {
            false
        }
    }

    private fun hasShizukuPermission(): Boolean {
        return try {
            isShizukuRunning() && Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED
        } catch (_: Exception) {
            false
        }
    }

    private fun isAllowedCapCutPath(rawPath: String): Boolean {
        if (rawPath.isBlank() || rawPath.contains("..") || rawPath.contains('\u0000')) return false
        val normalized = rawPath.trimEnd('/')
        return candidatePackages.any { pkg ->
            val base = "/storage/emulated/0/Android/data/$pkg"
            normalized == base || normalized.startsWith("$base/")
        }
    }

    private fun resolveTargetDir(targetPathOrFolder: String): String? {
        val candidate = if (targetPathOrFolder.startsWith("/")) {
            targetPathOrFolder.trimEnd('/')
        } else {
            val safeFolder = targetPathOrFolder.replace("..", "").trim('/')
            if (safeFolder.isEmpty()) return null
            "$defaultDraftRoot/$safeFolder"
        }
        return if (isAllowedCapCutPath(candidate)) candidate else null
    }

    private data class ShellResult(
        val exitCode: Int,
        val stdout: String,
        val stderr: String
    )

    private fun runShizukuShell(
        script: String,
        args: List<String> = emptyList(),
        stdinBytes: ByteArray? = null
    ): ShellResult {
        val cmd = ArrayList<String>(4 + args.size)
        cmd.add("sh")
        cmd.add("-c")
        cmd.add(script)
        cmd.add("_")
        cmd.addAll(args)

        val method = Shizuku::class.java.getDeclaredMethod(
            "newProcess",
            Array<String>::class.java,
            Array<String>::class.java,
            String::class.java
        )
        method.isAccessible = true

        val proc = method.invoke(null, cmd.toTypedArray(), null, null) as Process

        val outBuf = ByteArrayOutputStream()
        val errBuf = ByteArrayOutputStream()

        val outThread = Thread {
            try {
                proc.inputStream.copyTo(outBuf)
            } catch (_: Exception) {
            }
        }
        val errThread = Thread {
            try {
                proc.errorStream.copyTo(errBuf)
            } catch (_: Exception) {
            }
        }
        outThread.start()
        errThread.start()

        try {
            if (stdinBytes != null) {
                proc.outputStream.use { os ->
                    os.write(stdinBytes)
                    os.flush()
                }
            } else {
                proc.outputStream.close()
            }
        } catch (_: Exception) {
        }

        val exitCode = proc.waitFor()
        outThread.join(3000)
        errThread.join(3000)

        return ShellResult(
            exitCode = exitCode,
            stdout = outBuf.toString(Charsets.UTF_8.name()),
            stderr = errBuf.toString(Charsets.UTF_8.name())
        )
    }

    private fun listDraftsViaShell(): JSONArray {
        val script = """
            for pkg in com.lemon.lvoverseas com.lemon.lv com.lemon.lvoverseas.lite; do
              for root in \
                "/storage/emulated/0/Android/data/${'$'}pkg/files/CapCut/User Data/Projects/com.lveditor.draft" \
                "/storage/emulated/0/Android/data/${'$'}pkg/files/drafts" \
                "/storage/emulated/0/Android/data/${'$'}pkg/files/LV/drafts" \
                "/storage/emulated/0/Android/data/${'$'}pkg/files/com.lveditor.draft" \
                "/storage/emulated/0/Android/data/${'$'}pkg/files/Projects/com.lveditor.draft" \
                "/storage/emulated/0/Android/data/${'$'}pkg/files/capcut/drafts"; do
                if [ -d "${'$'}root" ]; then
                  find "${'$'}root" -mindepth 1 -maxdepth 1 -type d ! -name '.*' 2>/dev/null
                fi
              done
              if [ -d "/storage/emulated/0/Android/data/${'$'}pkg/files" ]; then
                find "/storage/emulated/0/Android/data/${'$'}pkg/files" -maxdepth 6 \( -name 'draft_content.json' -o -name 'draft_info.json' -o -name 'draft_meta_info.json' -o -name 'draft_virtual_store.json' \) 2>/dev/null | head -n 80
              fi
            done
        """.trimIndent()

        val res = runShizukuShell(script)
        val dirs = LinkedHashSet<String>()
        for (rawLine in res.stdout.lines()) {
            val line = rawLine.trim()
            if (line.isEmpty() || !isAllowedCapCutPath(line)) continue
            val dirPath = if (line.endsWith(".json")) {
                File(line).parent?.trimEnd('/') ?: continue
            } else {
                line.trimEnd('/')
            }
            if (isAllowedCapCutPath(dirPath)) {
                dirs.add(dirPath)
            }
        }

        val array = JSONArray()
        for (dirPath in dirs) {
            val folderName = File(dirPath).name
            var draftName = folderName
            val metaRes = runShizukuShell(
                "if [ -f \"${'$'}1/draft_meta_info.json\" ]; then head -c 4096 \"${'$'}1/draft_meta_info.json\"; fi",
                listOf(dirPath)
            )
            if (metaRes.stdout.isNotBlank()) {
                try {
                    val m = Regex("\"draft_name\"\\s*:\\s*\"([^\"]+)\"").find(metaRes.stdout)
                    val parsed = m?.groupValues?.getOrNull(1)?.trim()
                    if (!parsed.isNullOrEmpty()) draftName = parsed
                } catch (_: Exception) {
                }
            }
            if (draftName == folderName) {
                val contentRes = runShizukuShell(
                    "if [ -f \"${'$'}1/draft_content.json\" ]; then head -c 4096 \"${'$'}1/draft_content.json\"; fi",
                    listOf(dirPath)
                )
                if (contentRes.stdout.isNotBlank()) {
                    try {
                        val m = Regex("\"name\"\\s*:\\s*\"([^\"]+)\"").find(contentRes.stdout)
                        val parsed = m?.groupValues?.getOrNull(1)?.trim()
                        if (!parsed.isNullOrEmpty()) draftName = parsed
                    } catch (_: Exception) {
                    }
                }
            }

            array.put(
                JSONObject()
                    .put("folderName", folderName)
                    .put("draftName", draftName)
                    .put("modifiedAt", 0L)
                    .put("fullPath", dirPath)
            )
        }
        return array
    }

    private fun diagnoseViaShell(): JSONObject {
        val uidRes = runShizukuShell("id -u")
        val uid = uidRes.stdout.trim().toIntOrNull() ?: try { Shizuku.getUid() } catch (_: Exception) { -1 }

        val dataCheck = runShizukuShell(
            "if [ -d /storage/emulated/0/Android/data ]; then echo EXISTS; else echo MISSING; fi; " +
                "if ls /storage/emulated/0/Android/data >/dev/null 2>&1; then echo READABLE; else echo LOCKED; fi"
        )
        val dataLines = dataCheck.stdout.lines().map { it.trim() }

        val packagesArr = JSONArray()
        for (pkg in candidatePackages) {
            val check = runShizukuShell(
                "base=\"/storage/emulated/0/Android/data/${'$'}1\"; " +
                    "if [ -d \"${'$'}base\" ]; then echo PKG_OK; else echo PKG_NO; fi; " +
                    "if [ -d \"${'$'}base/files\" ]; then echo FILES_OK; ls -1p \"${'$'}base/files\" 2>/dev/null | head -n 20; else echo FILES_NO; fi",
                listOf(pkg)
            )
            val lines = check.stdout.lines().map { it.trim() }.filter { it.isNotEmpty() }
            val exists = lines.contains("PKG_OK")
            val filesExists = lines.contains("FILES_OK")
            val entries = JSONArray()
            for (l in lines) {
                if (l != "PKG_OK" && l != "PKG_NO" && l != "FILES_OK" && l != "FILES_NO") {
                    entries.put(l)
                }
            }
            packagesArr.put(
                JSONObject()
                    .put("package", pkg)
                    .put("exists", exists)
                    .put("readable", exists)
                    .put("filesExists", filesExists)
                    .put("filesReadable", filesExists)
                    .put("filesEntries", entries)
                    .put("knownHits", JSONArray())
            )
        }

        val drafts = listDraftsViaShell()
        val installedRes = runShizukuShell("pm list packages | grep -iE 'lemon|capcut|lveditor' | head -n 10")
        val installedPkgs = JSONArray()
        for (l in installedRes.stdout.lines()) {
            val t = l.trim().removePrefix("package:")
            if (t.isNotEmpty()) installedPkgs.put(t)
        }

        return JSONObject()
            .put("androidDataExists", dataLines.contains("EXISTS"))
            .put("androidDataReadable", dataLines.contains("READABLE"))
            .put("uid", uid)
            .put("packages", packagesArr)
            .put("installedCapCutPackages", installedPkgs)
            .put("draftCount", drafts.length())
            .put("drafts", drafts)
    }

    private fun writeFileViaShell(targetDir: String, relativePath: String, bytes: ByteArray, backupIfExists: Boolean): Boolean {
        val safeRel = relativePath.replace("..", "").trim('/')
        if (safeRel.isEmpty()) return false
        val fullFile = "$targetDir/$safeRel"
        if (!isAllowedCapCutPath(fullFile)) return false
        val script = "mkdir -p \"${'$'}(dirname \"${'$'}1\")\" && " +
            "if [ \"${'$'}2\" = \"1\" ] && [ -f \"${'$'}1\" ]; then cp -f \"${'$'}1\" \"${'$'}(dirname \"${'$'}1\")/draft_content.backup.json\"; fi && " +
            "cat > \"${'$'}1\""
        val res = runShizukuShell(script, listOf(fullFile, if (backupIfExists) "1" else "0"), bytes)
        return res.exitCode == 0
    }

    private fun bindFileService(): Pair<IShizukuFileService?, String?> {
        fileService?.let {
            if (it.asBinder().isBinderAlive) return Pair(it, null)
        }
        if (!hasShizukuPermission()) return Pair(null, "Izin Shizuku belum aktif.")

        val latch = CountDownLatch(1)
        var connectedService: IShizukuFileService? = null
        var bindError: String? = null
        val isDebuggable = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

        val args = Shizuku.UserServiceArgs(
            ComponentName(context.packageName, ShizukuFileService::class.java.name)
        )
            .daemon(true)
            .processNameSuffix("capcut_injector_v3")
            .debuggable(isDebuggable)
            .version(3)

        val connection = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
                connectedService = IShizukuFileService.Stub.asInterface(binder)
                fileService = connectedService
                latch.countDown()
            }

            override fun onServiceDisconnected(name: ComponentName?) {
                fileService = null
            }

            override fun onBindingDied(name: ComponentName?) {
                bindError = "Layanan Shizuku terputus (onBindingDied)."
                latch.countDown()
            }

            override fun onNullBinding(name: ComponentName?) {
                bindError = "Layanan Shizuku mengembalikan null binding."
                latch.countDown()
            }
        }

        activity.runOnUiThread {
            try {
                Shizuku.bindUserService(args, connection)
            } catch (t: Throwable) {
                bindError = "${t.javaClass.simpleName}: ${t.message}"
                latch.countDown()
            }
        }
        latch.await(6, TimeUnit.SECONDS)
        return Pair(connectedService, bindError)
    }

    @PluginMethod
    fun checkStatus(call: PluginCall) {
        val running = isShizukuRunning()
        val granted = hasShizukuPermission()
        val result = JSObject()
            .put("available", true)
            .put("running", running)
            .put("granted", granted)
        call.resolve(result)
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (!isShizukuRunning()) {
            call.reject("Layanan Shizuku belum berjalan. Buka aplikasi Shizuku lalu tekan Start.")
            return
        }
        if (hasShizukuPermission()) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        pendingPermissionCall = call
        Shizuku.requestPermission(permissionRequestCode)
    }

    @PluginMethod
    fun listDrafts(call: PluginCall) {
        if (!hasShizukuPermission()) {
            call.reject("Izin Shizuku belum aktif.")
            return
        }
        Thread {
            // Fast path: direct ShizukuRemoteProcess shell (avoids HyperOS UserService timeout)
            try {
                val arr = listDraftsViaShell()
                val jsArr = JSArray()
                for (i in 0 until arr.length()) {
                    jsArr.put(arr.getJSONObject(i))
                }
                call.resolve(JSObject().put("drafts", jsArr))
                return@Thread
            } catch (_: Throwable) {
                // Fall back to UserService AIDL
            }

            try {
                val (svc, bindErr) = bindFileService()
                if (svc == null) {
                    call.reject(
                        "Gagal terhubung ke layanan file Shizuku" +
                            (if (bindErr != null) ": $bindErr" else " (timeout).")
                    )
                    return@Thread
                }
                val raw = svc.listCapCutDrafts()
                val arr = JSONArray(raw)
                val jsArr = JSArray()
                for (i in 0 until arr.length()) {
                    jsArr.put(arr.getJSONObject(i))
                }
                call.resolve(JSObject().put("drafts", jsArr))
            } catch (e: Exception) {
                call.reject("Gagal membaca daftar proyek CapCut: ${e.message}")
            }
        }.start()
    }

    @PluginMethod
    fun diagnose(call: PluginCall) {
        if (!hasShizukuPermission()) {
            call.reject("Izin Shizuku belum aktif.")
            return
        }
        Thread {
            try {
                val obj = diagnoseViaShell()
                call.resolve(JSObject.fromJSONObject(obj))
                return@Thread
            } catch (_: Throwable) {
                // Fall back to UserService AIDL
            }

            try {
                val (svc, bindErr) = bindFileService()
                if (svc == null) {
                    call.reject(
                        "Gagal terhubung ke layanan file Shizuku" +
                            (if (bindErr != null) ": $bindErr" else " (timeout).")
                    )
                    return@Thread
                }
                val raw = svc.diagnosePaths()
                val obj = JSONObject(raw)
                call.resolve(JSObject.fromJSONObject(obj))
            } catch (e: Exception) {
                call.reject("Gagal memeriksa folder CapCut: ${e.message}")
            }
        }.start()
    }

    @PluginMethod
    fun injectDraft(call: PluginCall) {
        val rawTarget = call.getString("fullPath")?.takeIf { it.isNotBlank() }
            ?: call.getString("folderName")
            ?: return call.reject("folderName atau fullPath wajib diisi")
        val targetPath = resolveTargetDir(rawTarget)
            ?: return call.reject("Lokasi folder target tidak valid: $rawTarget")
        val draftContent = call.getString("draftContentJson") ?: return call.reject("draftContentJson wajib diisi")
        val draftMeta = call.getString("draftMetaJson") ?: "{}"
        val mediaArray = call.getArray("mediaFiles") ?: JSArray()

        if (!hasShizukuPermission()) {
            call.reject("Izin Shizuku belum diberikan.")
            return
        }

        Thread {
            // Fast path: direct ShizukuRemoteProcess shell binary write
            try {
                val okContent = writeFileViaShell(
                    targetPath,
                    "draft_content.json",
                    draftContent.toByteArray(Charsets.UTF_8),
                    true
                )
                val okMeta = writeFileViaShell(
                    targetPath,
                    "draft_meta_info.json",
                    draftMeta.toByteArray(Charsets.UTF_8),
                    false
                )
                if (!okContent || !okMeta) {
                    call.reject("Gagal menulis file JSON ke $targetPath lewat shell Shizuku.")
                    return@Thread
                }

                var mediaWritten = 0
                for (i in 0 until mediaArray.length()) {
                    val obj = mediaArray.getJSONObject(i)
                    val fileName = obj.optString("fileName")
                    val b64 = obj.optString("base64Data")
                    if (fileName.isNotEmpty() && b64.isNotEmpty()) {
                        val bytes = Base64.decode(b64, Base64.DEFAULT)
                        if (writeFileViaShell(targetPath, "Resources/$fileName", bytes, false)) {
                            mediaWritten += 1
                        }
                    }
                }

                call.resolve(
                    JSObject()
                        .put("injected", true)
                        .put("backupCreated", true)
                        .put("mediaWritten", mediaWritten)
                        .put("targetPath", targetPath)
                )
                return@Thread
            } catch (_: Throwable) {
                // Fall back to UserService AIDL
            }

            try {
                val (svc, bindErr) = bindFileService()
                if (svc == null) {
                    call.reject(
                        "Gagal terhubung ke layanan file Shizuku" +
                            (if (bindErr != null) ": $bindErr" else ".")
                    )
                    return@Thread
                }

                val contentB64 = Base64.encodeToString(draftContent.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                val metaB64 = Base64.encodeToString(draftMeta.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)

                val okContent = svc.writeDraftFile(targetPath, "draft_content.json", contentB64, true)
                val okMeta = svc.writeDraftFile(targetPath, "draft_meta_info.json", metaB64, false)
                if (!okContent || !okMeta) {
                    call.reject("Gagal menulis file JSON ke $targetPath.")
                    return@Thread
                }

                var mediaWritten = 0
                for (i in 0 until mediaArray.length()) {
                    val obj = mediaArray.getJSONObject(i)
                    val fileName = obj.optString("fileName")
                    val b64 = obj.optString("base64Data")
                    if (fileName.isNotEmpty() && b64.isNotEmpty()) {
                        if (svc.writeDraftFile(targetPath, "Resources/$fileName", b64, false)) {
                            mediaWritten += 1
                        }
                    }
                }

                call.resolve(
                    JSObject()
                        .put("injected", true)
                        .put("backupCreated", true)
                        .put("mediaWritten", mediaWritten)
                        .put("targetPath", targetPath)
                )
            } catch (e: Exception) {
                call.reject("Gagal menyuntik ke proyek CapCut: ${e.message}")
            }
        }.start()
    }

    @PluginMethod
    fun openCapCut(call: PluginCall) {
        val pm = context.packageManager
        val launchIntent = pm.getLaunchIntentForPackage("com.lemon.lvoverseas")
            ?: pm.getLaunchIntentForPackage("com.lemon.lv")
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launchIntent)
            call.resolve()
        } else {
            call.reject("Aplikasi CapCut (com.lemon.lvoverseas) belum terpasang.")
        }
    }
}
