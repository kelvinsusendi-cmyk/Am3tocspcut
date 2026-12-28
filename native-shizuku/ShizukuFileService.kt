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

    private val candidatePackages = listOf(
        "com.lemon.lvoverseas",
        "com.lemon.lv",
        "com.lemon.lvoverseas.lite"
    )

    private val defaultDraftRoot = File(
        "/storage/emulated/0/Android/data/com.lemon.lvoverseas/files/CapCut/User Data/Projects/com.lveditor.draft"
    )

    private val knownRelativeRoots = listOf(
        "files/CapCut/User Data/Projects/com.lveditor.draft",
        "files/drafts",
        "files/LV/drafts",
        "files/com.lveditor.draft",
        "files/Projects/com.lveditor.draft",
        "files/capcut/drafts"
    )

    private val draftMarkerFiles = setOf(
        "draft_content.json",
        "draft_info.json",
        "draft_meta_info.json",
        "draft_virtual_store.json"
    )

    private fun isAllowedTarget(file: File): Boolean {
        return try {
            val canonical = file.canonicalPath
            candidatePackages.any { pkg ->
                val base = File("/storage/emulated/0/Android/data/$pkg").canonicalPath
                canonical == base || canonical.startsWith("$base${File.separator}")
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun findDraftFoldersRecursive(
        root: File,
        depth: Int,
        maxDepth: Int,
        visited: MutableSet<String>,
        results: MutableList<File>,
        counter: IntArray
    ) {
        if (depth > maxDepth || counter[0] > 800 || results.size >= 40) return
        if (!root.exists() || !root.isDirectory || !root.canRead()) return

        val canonical = try {
            root.canonicalPath
        } catch (_: Exception) {
            return
        }
        if (!visited.add(canonical)) return
        counter[0] += 1

        val entries = root.listFiles() ?: return

        var hasMarker = false
        for (entry in entries) {
            if (entry.isFile && draftMarkerFiles.contains(entry.name)) {
                hasMarker = true
                break
            }
        }
        if (hasMarker) {
            results.add(root)
            return
        }

        val dirs = entries
            .filter {
                it.isDirectory &&
                    !it.name.startsWith(".") &&
                    !it.name.equals("cache", ignoreCase = true) &&
                    !it.name.equals("logs", ignoreCase = true) &&
                    !it.name.equals("log", ignoreCase = true) &&
                    !it.name.equals("temp", ignoreCase = true) &&
                    !it.name.equals("tmp", ignoreCase = true)
            }
            .sortedByDescending { it.lastModified() }

        for (dir in dirs) {
            findDraftFoldersRecursive(dir, depth + 1, maxDepth, visited, results, counter)
            if (counter[0] > 800 || results.size >= 40) break
        }
    }

    private fun extractDraftName(dir: File): String {
        val meta = File(dir, "draft_meta_info.json")
        if (meta.exists()) {
            try {
                val json = JSONObject(meta.readText(Charsets.UTF_8))
                val name = json.optString("draft_name", "").trim()
                if (name.isNotEmpty()) return name
            } catch (_: Exception) {
            }
        }
        val content = File(dir, "draft_content.json")
        if (content.exists()) {
            try {
                val json = JSONObject(content.readText(Charsets.UTF_8))
                val name = json.optString("name", "").trim()
                if (name.isNotEmpty()) return name
            } catch (_: Exception) {
            }
        }
        return dir.name
    }

    override fun listCapCutDrafts(): String {
        val found = mutableListOf<File>()
        val visited = mutableSetOf<String>()
        val counter = intArrayOf(0)

        // 1. Check known draft roots first (instant)
        for (pkg in candidatePackages) {
            val pkgDir = File("/storage/emulated/0/Android/data/$pkg")
            if (!pkgDir.exists()) continue
            for (rel in knownRelativeRoots) {
                val candidate = File(pkgDir, rel)
                if (candidate.exists() && candidate.isDirectory) {
                    val subdirs = candidate.listFiles { f -> f.isDirectory && !f.name.startsWith(".") }
                        ?.sortedByDescending { it.lastModified() }
                        ?: emptyList()
                    for (sub in subdirs) {
                        val cPath = try { sub.canonicalPath } catch (_: Exception) { continue }
                        if (visited.add(cPath)) {
                            found.add(sub)
                        }
                    }
                }
            }
        }

        // 2. Fallback: scan entire Android/data/<pkg>/files tree for any draft JSON markers
        if (found.isEmpty()) {
            for (pkg in candidatePackages) {
                val filesDir = File("/storage/emulated/0/Android/data/$pkg/files")
                if (filesDir.exists() && filesDir.isDirectory) {
                    findDraftFoldersRecursive(filesDir, 0, 6, visited, found, counter)
                }
            }
        }

        val sorted = found.sortedByDescending { it.lastModified() }
        val array = JSONArray()
        for (dir in sorted) {
            val item = JSONObject().apply {
                put("folderName", dir.name)
                put("draftName", extractDraftName(dir))
                put("modifiedAt", dir.lastModified())
                put("fullPath", dir.absolutePath)
            }
            array.put(item)
        }
        return array.toString()
    }

    override fun diagnosePaths(): String {
        val report = JSONObject()
        val dataRoot = File("/storage/emulated/0/Android/data")
        report.put("androidDataExists", dataRoot.exists())
        report.put("androidDataReadable", dataRoot.canRead())
        report.put("uid", android.os.Process.myUid())

        val packagesArr = JSONArray()
        for (pkg in candidatePackages) {
            val pkgDir = File(dataRoot, pkg)
            val info = JSONObject().apply {
                put("package", pkg)
                put("exists", pkgDir.exists())
                put("readable", pkgDir.canRead())
                val filesDir = File(pkgDir, "files")
                put("filesExists", filesDir.exists())
                put("filesReadable", filesDir.canRead())
                val topEntries = JSONArray()
                if (filesDir.exists() && filesDir.canRead()) {
                    filesDir.listFiles()
                        ?.sortedBy { it.name }
                        ?.take(20)
                        ?.forEach { f ->
                            topEntries.put(if (f.isDirectory) "${f.name}/" else f.name)
                        }
                }
                put("filesEntries", topEntries)

                val knownHits = JSONArray()
                for (rel in knownRelativeRoots) {
                    val c = File(pkgDir, rel)
                    if (c.exists()) knownHits.put(rel)
                }
                put("knownHits", knownHits)
            }
            packagesArr.put(info)
        }
        report.put("packages", packagesArr)

        val scanned = JSONArray(listCapCutDrafts())
        report.put("draftCount", scanned.length())
        report.put("drafts", scanned)
        return report.toString()
    }

    override fun writeDraftFile(
        targetPathOrFolder: String,
        relativePath: String,
        base64Content: String,
        backupIfExists: Boolean
    ): Boolean {
        return try {
            val safeRel = relativePath.replace("..", "").trim('/')
            val targetDir = if (targetPathOrFolder.startsWith("/")) {
                File(targetPathOrFolder).canonicalFile
            } else {
                val safeFolder = targetPathOrFolder.replace("..", "").trim('/')
                File(defaultDraftRoot, safeFolder).canonicalFile
            }

            if (!isAllowedTarget(targetDir)) {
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
