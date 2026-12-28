import fs from 'fs';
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
  vars = vars.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 24');
  fs.writeFileSync(varsPath, vars, 'utf8');
}

// Patch android/app/build.gradle to enable Kotlin, AIDL, and Shizuku SDK 13.1.5
const gradlePath = path.join(androidAppDir, 'build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');

if (!gradle.includes('kotlin-android')) {
  gradle = gradle.replace(
    "apply plugin: 'com.android.application'",
    "apply plugin: 'com.android.application'\napply plugin: 'org.jetbrains.kotlin.android'"
  );
}
if (!gradle.includes('buildFeatures')) {
  gradle = gradle.replace(
    'android {',
    'android {\n    buildFeatures {\n        aidl true\n    }\n    kotlinOptions {\n        jvmTarget = "17"\n    }'
  );
}
if (!gradle.includes('dev.rikka.shizuku:api')) {
  gradle = gradle.replace(
    'dependencies {',
    'dependencies {\n    implementation "dev.rikka.shizuku:api:13.1.5"\n    implementation "dev.rikka.shizuku:provider:13.1.5"'
  );
}
fs.writeFileSync(gradlePath, gradle, 'utf8');

// Patch root android/build.gradle to include Kotlin Gradle plugin
const rootGradlePath = path.resolve('android/build.gradle');
let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
if (!rootGradle.includes('kotlin-gradle-plugin')) {
  rootGradle = rootGradle.replace(
    'dependencies {',
    'dependencies {\n        classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:1.9.24"'
  );
  fs.writeFileSync(rootGradlePath, rootGradle, 'utf8');
}

// Patch AndroidManifest.xml so app registers inside Shizuku Application management
const manifestPath = path.join(srcMain, 'AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes('moe.shizuku.manager.permission.API_V23')) {
  manifest = manifest.replace(
    '</manifest>',
    '    <uses-permission android:name="moe.shizuku.manager.permission.API_V23" />\n    <queries>\n        <package android:name="com.lemon.lvoverseas" />\n        <package android:name="moe.shizuku.privileged.api" />\n    </queries>\n</manifest>'
  );
}
if (!manifest.includes('rikka.shizuku.ShizukuProvider')) {
  const providerXml = [
    '        <provider',
    '            android:name="rikka.shizuku.ShizukuProvider"',
    '            android:authorities="${applicationId}.shizuku"',
    '            android:multiprocess="false"',
    '            android:enabled="true"',
    '            android:exported="true"',
    '            android:permission="android.permission.INTERACT_ACROSS_USERS_FULL" />',
  ].join('\n');
  manifest = manifest.replace('</application>', providerXml + '\n    </application>');
}
fs.writeFileSync(manifestPath, manifest, 'utf8');

console.log('Shizuku native plugin & manifest patch applied successfully!');
