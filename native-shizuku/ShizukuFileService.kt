package id.amkecapcut.studio

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.system.exitProcess

/**
 * Berjalan di proses privileged shell milik Shizuku sehingga dapat membaca
 * dan menulis folder Android/data/com.lemon.lvoverseas/ pada Android 11-15
 * tanpa perlu root!
 */
class ShizukuFileService : IShizukuFileService.Stub() {

    private val capCutDraftRoot = File(
        "/storage/emulated/0/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft"
    )

    override fun listCapCutDrafts(): String {
        val array = JSONArray()
        if (!capCutDraftRoot.exists() || !capCutDraftRoot.isDirectory) {
            return array.toString()
        }
        val dirs = capCutDraftRoot.listFiles { f -> f.isDirectory && !f.name.startsWith(".") }
            ?.sortedByDescending { it.lastModified() }
            ?: emptyList()

        for (dir in dirs) {
            var draftName = dir.name
            val contentFile = File(dir, "draft_content.json")
            if (contentFile.exists()) {
                try {
                    val json = JSONObject(contentFile.readText(Charsets.UTF_8))
                    val parsedName = json.optString("name", "").trim()
                    if (parsedName.isNotEmpty()) {
                        draftName = parsedName
                    }
                } catch (_: Exception) {
                }
            }
            val item = JSONObject().apply {
                put("folderName", dir.name)
                put("draftName", draftName)
                put("modifiedAt", dir.lastModified())
            }
            array.put(item)
        }
        return array.toString()
    }

    override fun writeDraftFile(
        folderName: String,
        relativePath: String,
        base64Content: String,
        backupIfExists: Boolean
    ): Boolean {
        return try {
            val safeFolder = folderName.replace("..", "").trim('/')
            val safeRel = relativePath.replace("..", "").trim('/')
            val targetDir = File(capCutDraftRoot, safeFolder).canonicalFile
            val rootCanonical = capCutDraftRoot.canonicalFile
            if (!targetDir.path.startsWith(rootCanonical.path + File.separator)) {
                return false
            }

            val outFile = File(targetDir, safeRel).canonicalFile
            if (!outFile.path.startsWith(targetDir.path + File.separator)) {
                return false
            }

            outFile.parentFile?.mkdirs()

            if (backupIfExists && outFile.exists()) {
                outFile.parentFile?.let { parent ->
                    val backup = File(parent, "draft_content.backup.json")
                    outFile.copyTo(backup, overwrite = true)
                }
            }

            val bytes = Base64.decode(base64Content, Base64.DEFAULT)
            outFile.writeBytes(bytes)
            true
        } catch (_: Exception) {
            false
        }
    }

    override fun destroy() {
        exitProcess(0)
    }
}
