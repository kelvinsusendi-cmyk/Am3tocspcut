import JSZip from 'jszip';

/**
 * Generates a complete, automated Native Android APK Build Kit using
 * Capacitor + Rikka Shizuku SDK (API_V23) + AIDL UserService so the compiled
 * APK appears inside Shizuku's Application Management list and injects
 * draft_content.json, draft_meta_info.json, and Resources/ directly into
 * CapCut's Android/data folder in one tap.
 */
export async function buildAndroidApkKitZip(): Promise<Blob> {
  const zip = new JSZip();
  const root = zip.folder('am-ke-capcut-native-shizuku') || zip;

  root.file(
    'capacitor.config.json',
    JSON.stringify(
      {
        appId: 'id.amkecapcut.studio',
        appName: 'AM ke CapCut',
        webDir: 'dist',
        android: {
          allowMixedContent: false,
          backgroundColor: '#0D101B',
        },
        server: {
          androidScheme: 'https',
        },
      },
      null,
      2
    )
  );

  // Automated GitHub Actions workflow that adds Android, injects Shizuku native code, and builds app-debug.apk
  const workflow = root.folder('.github')?.folder('workflows');
  workflow?.file(
    'build-apk.yml',
    `name: Build Native Shizuku APK

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: Setup Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Prepare Android SDK (pre-installed on ubuntu-latest)
        run: |
          SDKMANAGER="\${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager"
          if [ -x "\$SDKMANAGER" ]; then
            yes | "\$SDKMANAGER" --licenses > /dev/null 2>&1 || true
            "\$SDKMANAGER" "platforms;android-34" "build-tools;34.0.0" > /dev/null 2>&1 || true
          fi
          echo "ANDROID_HOME=\${ANDROID_HOME}"
          echo "ANDROID_SDK_ROOT=\${ANDROID_HOME}" >> "\$GITHUB_ENV"

      - name: Install dependencies & build web app
        run: |
          npm install --legacy-peer-deps --no-audit --no-fund
          npm run build

      - name: Add Capacitor 6 Android platform
        run: |
          npm install --no-save --legacy-peer-deps @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6
          if [ ! -d "android" ]; then npx cap add android; fi

      - name: Apply Native Shizuku Plugin & Manifest patch
        run: node native-shizuku/apply-shizuku.mjs

      - name: Sync Capacitor Android
        run: npx cap sync android

      - name: Build Native Debug APK
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug --no-daemon

      - name: Upload Native APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: AM-ke-CapCut-Native-Shizuku-APK
          path: android/app/build/outputs/apk/debug/app-debug.apk
`
  );

  const shizukuDir = root.folder('native-shizuku');

  // 1. AIDL interface executed inside Shizuku shell UID process
  shizukuDir?.file(
    'IShizukuFileService.aidl',
    `package id.amkecapcut.studio;

interface IShizukuFileService {
    String listCapCutDrafts() = 1;
    boolean writeDraftFile(String targetPathOrFolder, String relativePath, String base64Content, boolean backupIfExists) = 2;
    String diagnosePaths() = 3;
    void destroy() = 16777114;
}
`
  );

  // 2. Shizuku UserService Kotlin implementation
  shizukuDir?.file(
    'ShizukuFileService.kt',
    `package id.amkecapcut.studio

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.system.exitProcess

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
                canonical == base || canonical.startsWith("$base\${File.separator}")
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
                            topEntries.put(if (f.isDirectory) "\${f.name}/" else f.name)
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
`
  );

  // 3. Capacitor Plugin bridging JS <-> Shizuku UserService
  shizukuDir?.file(
    'ShizukuCapCutPlugin.kt',
    `package id.amkecapcut.studio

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
                call.reject("Gagal membaca daftar proyek CapCut: \${e.message}")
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
                call.reject("Gagal memeriksa folder CapCut: \${e.message}")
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
                call.reject("Gagal menyuntik ke proyek CapCut: \${e.message}")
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
`
  );

  // 4. MainActivity.kt registering ShizukuCapCutPlugin
  shizukuDir?.file(
    'MainActivity.kt',
    `package id.amkecapcut.studio

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ShizukuCapCutPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
`
  );

  // 5. Automated patcher run inside GitHub Actions right after `npx cap add android`
  shizukuDir?.file(
    'apply-shizuku.mjs',
    `import fs from 'fs';
import path from 'path';

const androidAppDir = path.resolve('android/app');
const srcMain = path.join(androidAppDir, 'src/main');
const pkgDir = path.join(srcMain, 'java/id/amkecapcut/studio');
const aidlDir = path.join(srcMain, 'aidl/id/amkecapcut/studio');

fs.mkdirSync(pkgDir, { recursive: true });
fs.mkdirSync(aidlDir, { recursive: true });

// Remove default Java MainActivity if present so Kotlin MainActivity takes over cleanly
const oldJavaMain = path.join(pkgDir, 'MainActivity.java');
if (fs.existsSync(oldJavaMain)) fs.unlinkSync(oldJavaMain);

// Copy Kotlin plugin, UserService, MainActivity, and AIDL interface
fs.copyFileSync('native-shizuku/IShizukuFileService.aidl', path.join(aidlDir, 'IShizukuFileService.aidl'));
fs.copyFileSync('native-shizuku/ShizukuFileService.kt', path.join(pkgDir, 'ShizukuFileService.kt'));
fs.copyFileSync('native-shizuku/ShizukuCapCutPlugin.kt', path.join(pkgDir, 'ShizukuCapCutPlugin.kt'));
fs.copyFileSync('native-shizuku/MainActivity.kt', path.join(pkgDir, 'MainActivity.kt'));

// Ensure minSdkVersion is at least 24 for Rikka Shizuku SDK 13.1.5 compatibility
const varsPath = path.resolve('android/variables.gradle');
if (fs.existsSync(varsPath)) {
  let vars = fs.readFileSync(varsPath, 'utf8');
  vars = vars.replace(/minSdkVersion\\s*=\\s*\\d+/, 'minSdkVersion = 24');
  fs.writeFileSync(varsPath, vars, 'utf8');
}

// Patch android/app/build.gradle to enable Kotlin, AIDL, and Shizuku SDK 13.1.5
const gradlePath = path.join(androidAppDir, 'build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');

if (!gradle.includes('kotlin-android')) {
  gradle = gradle.replace(
    "apply plugin: 'com.android.application'",
    "apply plugin: 'com.android.application'\\napply plugin: 'org.jetbrains.kotlin.android'"
  );
}
if (!gradle.includes('buildFeatures')) {
  gradle = gradle.replace(
    'android {',
    'android {\\n    buildFeatures {\\n        aidl true\\n    }\\n    kotlinOptions {\\n        jvmTarget = \"17\"\\n    }'
  );
}
if (!gradle.includes('dev.rikka.shizuku:api')) {
  gradle = gradle.replace(
    'dependencies {',
    'dependencies {\\n    implementation \"dev.rikka.shizuku:api:13.1.5\"\\n    implementation \"dev.rikka.shizuku:provider:13.1.5\"'
  );
}
fs.writeFileSync(gradlePath, gradle, 'utf8');

// Patch root android/build.gradle to include Kotlin Gradle plugin
const rootGradlePath = path.resolve('android/build.gradle');
let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
if (!rootGradle.includes('kotlin-gradle-plugin')) {
  rootGradle = rootGradle.replace(
    'dependencies {',
    'dependencies {\\n        classpath \"org.jetbrains.kotlin:kotlin-gradle-plugin:1.9.24\"'
  );
  fs.writeFileSync(rootGradlePath, rootGradle, 'utf8');
}

// Patch AndroidManifest.xml so app registers inside Shizuku Application management
const manifestPath = path.join(srcMain, 'AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes('moe.shizuku.manager.permission.API_V23')) {
  manifest = manifest.replace(
    '</manifest>',
    '    <uses-permission android:name=\"moe.shizuku.manager.permission.API_V23\" />\\n    <queries>\\n        <package android:name=\"com.lemon.lvoverseas\" />\\n        <package android:name=\"moe.shizuku.privileged.api\" />\\n    </queries>\\n</manifest>'
  );
}
if (!manifest.includes('rikka.shizuku.ShizukuProvider')) {
  const providerXml = [
    '        <provider',
    '            android:name=\"rikka.shizuku.ShizukuProvider\"',
    '            android:authorities=\"\${applicationId}.shizuku\"',
    '            android:multiprocess=\"false\"',
    '            android:enabled=\"true\"',
    '            android:exported=\"true\"',
    '            android:permission=\"android.permission.INTERACT_ACROSS_USERS_FULL\" />',
  ].join('\\n');
  manifest = manifest.replace('</application>', providerXml + '\\n    </application>');
}
fs.writeFileSync(manifestPath, manifest, 'utf8');

console.log('Shizuku native plugin & manifest patch applied successfully!');
`
  );

  root.file(
    'CARA_BUILD_APK_SHIZUKU.txt',
    [
      'PANDUAN BUILD APK NATIVE + SHIZUKU (OTOMATIS SUNTIK CAPCUT)',
      '=============================================================',
      '',
      'Paket ini mengubah AM ke CapCut Studio menjadi APK Android NATIVE asli',
      'yang muncul langsung di daftar Aplikasi Shizuku (seperti ZArchiver / MT)',
      'dan dapat menyuntik draft JSON + media langsung ke CapCut dalam 1 klik!',
      '',
      'CARA OTOMATIS VIA GITHUB ACTIONS (TANPA ANDROID STUDIO):',
      '1. Push/sync proyek web AM ke CapCut Studio ke repository GitHub Anda.',
      '2. Ekstrak ZIP ini, lalu salin SEMUA isinya ke root repository GitHub tersebut:',
      '   - capacitor.config.json',
      '   - .github/workflows/build-apk.yml',
      '   - native-shizuku/  (berisi plugin Kotlin Shizuku + skrip auto-patch)',
      '3. Buka tab Actions di GitHub -> klik "Build Native Shizuku APK" -> Run workflow.',
      '4. Tunggu sekitar 4-6 menit sampai hijau selesai.',
      '5. Unduh Artifacts -> "AM-ke-CapCut-Native-Shizuku-APK" -> ekstrak -> instal app-debug.apk!',
      '',
      'SETELAH APK TERPASANG DI HP:',
      '1. Buka Shizuku (pastikan status "Shizuku is running").',
      '2. Masuk ke Application management -> "AM ke CapCut" sekarang MUNCUL di daftar!',
      '   Geser toggle menjadi ON.',
      '3. Buka CapCut -> buat 1 proyek baru dengan 1 foto sementara -> keluar.',
      '4. Buka AM ke CapCut -> pilih preset XML -> tekan Export ->',
      '   langsung muncul panel "Suntik Langsung ke CapCut (Shizuku Native)"!',
      '   Pilih proyek target -> klik Suntik Langsung -> klik Buka CapCut!',
      '',
    ].join('\n')
  );

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
