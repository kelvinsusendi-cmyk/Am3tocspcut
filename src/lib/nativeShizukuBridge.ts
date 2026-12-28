export interface ShizukuStatus {
  isNativeApk: boolean;
  available: boolean;
  running: boolean;
  granted: boolean;
}

export interface CapCutDraftEntry {
  folderName: string;
  draftName: string;
  modifiedAt: number;
  fullPath?: string;
}

export interface ShizukuPackageDiagnostic {
  package: string;
  exists: boolean;
  readable: boolean;
  filesExists: boolean;
  filesReadable: boolean;
  filesEntries: string[];
  knownHits: string[];
}

export interface ShizukuDiagnosticReport {
  androidDataExists: boolean;
  androidDataReadable: boolean;
  uid: number;
  packages: ShizukuPackageDiagnostic[];
  installedCapCutPackages?: string[];
  draftCount: number;
  drafts: CapCutDraftEntry[];
}

interface ShizukuMediaPayload {
  fileName: string;
  base64Data: string;
}

interface ShizukuCapCutPlugin {
  checkStatus: () => Promise<{ available: boolean; running: boolean; granted: boolean }>;
  requestPermission: () => Promise<{ granted: boolean }>;
  listDrafts: () => Promise<{ drafts: CapCutDraftEntry[] }>;
  diagnose?: () => Promise<ShizukuDiagnosticReport>;
  injectDraft: (options: {
    folderName: string;
    fullPath?: string;
    draftContentJson: string;
    draftMetaJson: string;
    mediaFiles: ShizukuMediaPayload[];
  }) => Promise<{ injected: boolean; backupCreated: boolean; mediaWritten: number; targetPath: string }>;
  openCapCut: () => Promise<void>;
}

function getNativePlugin(): ShizukuCapCutPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: { ShizukuCapCut?: ShizukuCapCutPlugin };
      };
    }
  ).Capacitor;
  if (!cap?.Plugins?.ShizukuCapCut) return null;
  return cap.Plugins.ShizukuCapCut;
}

export function isNativeShizukuApk(): boolean {
  return getNativePlugin() !== null;
}

export async function checkShizukuStatus(): Promise<ShizukuStatus> {
  const plugin = getNativePlugin();
  if (!plugin) {
    return {
      isNativeApk: false,
      available: false,
      running: false,
      granted: false,
    };
  }
  try {
    const res = await plugin.checkStatus();
    return {
      isNativeApk: true,
      available: Boolean(res.available),
      running: Boolean(res.running),
      granted: Boolean(res.granted),
    };
  } catch {
    return {
      isNativeApk: true,
      available: true,
      running: false,
      granted: false,
    };
  }
}

export async function requestShizukuPermission(): Promise<boolean> {
  const plugin = getNativePlugin();
  if (!plugin) return false;
  const res = await plugin.requestPermission();
  return Boolean(res.granted);
}

export async function listNativeCapCutDrafts(): Promise<CapCutDraftEntry[]> {
  const plugin = getNativePlugin();
  if (!plugin) return [];
  const res = await plugin.listDrafts();
  return Array.isArray(res.drafts) ? res.drafts : [];
}

export async function diagnoseShizukuCapCut(): Promise<ShizukuDiagnosticReport | null> {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.diagnose !== 'function') return null;
  return plugin.diagnose();
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export async function injectDraftViaShizuku(params: {
  folderName: string;
  fullPath?: string;
  draftContentJson: string;
  draftMetaJson: string;
  mediaFiles: { fileName: string; file: File }[];
}): Promise<{ injected: boolean; backupCreated: boolean; mediaWritten: number; targetPath: string }> {
  const plugin = getNativePlugin();
  if (!plugin) {
    throw new Error('Plugin native Shizuku hanya tersedia di APK native.');
  }

  const encodedMedia: ShizukuMediaPayload[] = [];
  for (const item of params.mediaFiles) {
    const base64Data = await fileToBase64(item.file);
    encodedMedia.push({
      fileName: item.fileName,
      base64Data,
    });
  }

  return plugin.injectDraft({
    folderName: params.folderName,
    fullPath: params.fullPath,
    draftContentJson: params.draftContentJson,
    draftMetaJson: params.draftMetaJson,
    mediaFiles: encodedMedia,
  });
}

export async function openCapCutNative(): Promise<void> {
  const plugin = getNativePlugin();
  if (plugin) {
    await plugin.openCapCut();
    return;
  }
  window.location.href = 'capcut://';
}
