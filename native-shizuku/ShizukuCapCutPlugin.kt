package id.amkecapcut.studio

import android.content.ComponentName
import android.content.Intent
import android.content.ServiceConnection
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
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@CapacitorPlugin(name = "ShizukuCapCut")
class ShizukuCapCutPlugin : Plugin() {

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

    private fun bindFileService(): IShizukuFileService? {
        fileService?.let {
            if (it.asBinder().isBinderAlive) return it
        }
        if (!hasShizukuPermission()) return null

        val latch = CountDownLatch(1)
        var connectedService: IShizukuFileService? = null

        val args = Shizuku.UserServiceArgs(
            ComponentName(context.packageName, ShizukuFileService::class.java.name)
        )
            .daemon(false)
            .processNameSuffix("capcut_injector_v2")
            .debuggable(false)
            .version(2)

        val connection = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
                connectedService = IShizukuFileService.Stub.asInterface(binder)
                fileService = connectedService
                latch.countDown()
            }

            override fun onServiceDisconnected(name: ComponentName?) {
                fileService = null
            }
        }

        activity.runOnUiThread {
            Shizuku.bindUserService(args, connection)
        }
        latch.await(10, TimeUnit.SECONDS)
        return connectedService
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
            try {
                val svc = bindFileService()
                if (svc == null) {
                    call.reject("Gagal terhubung ke layanan file Shizuku (timeout 10 detik). Coba restart Shizuku.")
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
                val svc = bindFileService()
                if (svc == null) {
                    call.reject("Gagal terhubung ke layanan file Shizuku (timeout 10 detik). Coba restart Shizuku.")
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
        val targetPath = call.getString("fullPath")?.takeIf { it.isNotBlank() }
            ?: call.getString("folderName")
            ?: return call.reject("folderName atau fullPath wajib diisi")
        val draftContent = call.getString("draftContentJson") ?: return call.reject("draftContentJson wajib diisi")
        val draftMeta = call.getString("draftMetaJson") ?: "{}"
        val mediaArray = call.getArray("mediaFiles") ?: JSArray()

        if (!hasShizukuPermission()) {
            call.reject("Izin Shizuku belum diberikan.")
            return
        }

        Thread {
            try {
                val svc = bindFileService()
                if (svc == null) {
                    call.reject("Gagal terhubung ke layanan file Shizuku.")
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

                val result = JSObject()
                    .put("injected", true)
                    .put("backupCreated", true)
                    .put("mediaWritten", mediaWritten)
                    .put("targetPath", targetPath)
                call.resolve(result)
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
